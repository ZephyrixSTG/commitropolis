import { spawn, execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import { collectCloses, creditMerges } from './credit.js';
import { closingRefs } from './issues.js';

const HEADER = '\x01';
const FIELD = '\x1f';
const SUBMODULE = '160000';

/** Marks a file as absent in its event list. */
export const GONE = -1;

export function repoInfo(path) {
  const git = (...args) =>
    execFileSync('git', ['-C', path, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  let root;
  try {
    root = git('rev-parse', '--show-toplevel');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('git is not installed, or is not on your PATH.');
    throw new Error(`${path} is not inside a git working tree.`);
  }
  try {
    git('rev-parse', '--verify', 'HEAD');
  } catch {
    throw new Error(`${root} has no commits yet. Make one, then try again.`);
  }
  return { root, name: basename(root), shallow: git('rev-parse', '--is-shallow-repository') === 'true' };
}

/**
 * Follows the main line of history (first parents only), so each merge counts
 * as one step and running line totals match the files at HEAD.
 *
 * exclude takes glob patterns. skip takes a function of a file's final path.
 */
export async function readHistory(root, { exclude = [], skip = () => false } = {}) {
  const parser = new HistoryParser();
  const [{ credits, closes }] = await Promise.all([
    readCredits(root),
    streamLog(root, [
      '--reverse', '--first-parent', '--diff-merges=first-parent', '-M', '--raw', '--numstat',
      '--no-ext-diff', '--no-textconv',
      `--format=tformat:${HEADER}%H${FIELD}%h${FIELD}%ct${FIELD}%aN${FIELD}%s`,
      'HEAD', '--', '.', ...exclude.map((pattern) => `:(exclude,glob)${pattern}`),
    ], (token) => parser.push(token)),
  ]);
  return parser.finish({ credits, closes, skip });
}

/** Reads every commit on every merged branch, to see who touched what and which issues they closed. */
async function readCredits(root) {
  const log = [];
  await streamLog(root, [
    '--topo-order', '--name-only', '--no-renames', '--diff-merges=off',
    `--format=tformat:${HEADER}%H${FIELD}%P${FIELD}%aN${FIELD}%B`, 'HEAD',
  ], (token) => {
    const text = token.startsWith('\n') ? token.slice(1) : token;
    if (text.startsWith(HEADER)) {
      const [id, parents, author, ...message] = text.slice(1).split(FIELD);
      log.push({ id, parents: parents.split(' ').filter(Boolean), author, paths: [], closes: closingRefs(message.join(FIELD)) });
    } else if (text) log.at(-1).paths.push(text);
  });
  return { credits: creditMerges(log), closes: collectCloses(log) };
}

/** Runs `git log -z` and hands over its NUL-separated tokens one at a time. */
async function streamLog(root, args, onToken) {
  const child = spawn('git', ['-C', root, '-c', 'log.showSignature=false', 'log', '-z', '--no-color', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  const closed = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  child.stdout.setEncoding('utf8');
  let rest = '';
  for await (const chunk of child.stdout) {
    const tokens = (rest + chunk).split('\0');
    rest = tokens.pop();
    tokens.forEach(onToken);
  }
  const code = await closed;
  if (code !== 0) throw new Error(`git log failed: ${stderr.trim()}`);
}

/**
 * Consumes the NUL-separated tokens of `git log -z --raw --numstat`.
 * --raw says what happened to each path (added, deleted, renamed);
 * --numstat says how many lines moved. Neither is enough alone.
 */
export class HistoryParser {
  commits = [];
  files = [];
  #byPath = new Map();
  #commit = null;
  #pending = null; // a record still waiting for its path tokens

  push(token) {
    if (this.#pending) {
      const { paths, need, done } = this.#pending;
      paths.push(token);
      if (paths.length === need) {
        this.#pending = null;
        done(...paths);
      }
      return;
    }
    if (token.startsWith('\n')) token = token.slice(1);
    if (token === '') return;
    if (token.startsWith(HEADER)) return this.#startCommit(token);
    if (token.startsWith(':')) return this.#rawRecord(token);
    this.#numstatRecord(token);
  }

  /** Applies merge credits, and leaves out files that skip() matches. */
  finish({ credits = new Map(), closes = new Map(), skip = () => false } = {}) {
    this.#endCommit();
    const commits = this.commits.map(({ id, ...commit }) => {
      const lead = credits.get(id)?.lead ?? commit.author;
      return { ...commit, author: lead, merger: lead === commit.author ? null : commit.author, closes: closes.get(id) ?? [], changed: 0 };
    });
    const files = this.files.filter((file) => !skip(file.path));
    for (const file of files) {
      file.authors = file.touches.map(({ path, changed }, i) => {
        const index = file.events[i * 2];
        commits[index].changed += changed;
        return credits.get(this.commits[index].id)?.byPath.get(path) ?? this.commits[index].author;
      });
      delete file.touches;
    }
    return { commits, files, skipped: this.files.length - files.length };
  }

  #startCommit(token) {
    this.#endCommit();
    const [id, hash, time, author, ...subject] = token.slice(1).split(FIELD);
    this.#commit = {
      id, hash, time: Number(time), author, subject: subject.join(FIELD),
      records: [], stats: new Map(),
    };
  }

  #rawRecord(token) {
    const [oldMode, newMode, , , status] = token.slice(1).split(' ');
    const kind = status[0];
    const skip = oldMode === SUBMODULE || newMode === SUBMODULE;
    const commit = this.#commit;
    this.#pending = {
      paths: [], need: kind === 'R' ? 2 : 1,
      done: (from, to = from) => { if (!skip) commit.records.push({ kind, from, to }); },
    };
  }

  #numstatRecord(token) {
    const [added, removed, ...path] = token.split('\t');
    const stats = this.#commit.stats;
    const stat = added === '-'
      ? { binary: true, added: 0, removed: 0 }
      : { binary: false, added: Number(added), removed: Number(removed) };
    const name = path.join('\t');
    if (name) stats.set(name, stat);
    else this.#pending = { paths: [], need: 2, done: (_from, to) => stats.set(to, stat) };
  }

  #endCommit() {
    const commit = this.#commit;
    if (!commit) return;
    const index = this.commits.length;

    for (const { kind, from, to } of commit.records) {
      let file = this.#byPath.get(from);
      if (file && from !== to) {
        this.#byPath.delete(from);
        file.path = to;
        this.#byPath.set(to, file);
      }
      if (!file) {
        file = { path: to, binary: false, lines: 0, peak: 0, events: [], touches: [] };
        this.#byPath.set(to, file);
        this.files.push(file);
      }
      const stat = commit.stats.get(to) ?? { binary: false, added: 0, removed: 0 };
      file.lines = Math.max(0, file.lines + stat.added - stat.removed);
      file.binary = stat.binary;
      file.peak = Math.max(file.peak, file.lines);
      file.events.push(index, kind === 'D' ? GONE : file.lines);
      if (kind === 'D') file.lines = 0;
      file.touches.push({ path: to, changed: stat.added + stat.removed });
    }

    const { id, hash, time, author, subject } = commit;
    this.commits.push({ id, hash, time, author, subject });
    this.#commit = null;
  }
}
