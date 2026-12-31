#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildCity } from '../src/city.js';
import { isGenerated } from '../src/generated.js';
import { readHistory, repoInfo } from '../src/git.js';
import { renderPage } from '../src/page.js';

const HELP = `Turn a git repo into a 3D city you can watch being built.

Usage: commitropolis [repo] [options]

  repo                  Path to a git repo (default: current folder)
  -o, --output <file>   Where to write the page (default: <repo>-city.html)
  -x, --exclude <glob>  Leave out matching files, e.g. "vendor/**" (repeatable)
      --all             Keep generated files such as lockfiles and vendor folders
      --max-files <n>   Most buildings to draw (default: 5000)
      --open            Open the city in your browser when it is ready
  -h, --help            Show this help
`;

function openInBrowser(file) {
  const [command, ...args] = {
    darwin: ['open', file],
    win32: ['explorer.exe', file],
  }[process.platform] ?? ['xdg-open', file];
  spawn(command, args, { stdio: 'ignore', detached: true })
    .on('error', () => console.error(`Could not start a browser. Open ${file} yourself.`))
    .unref();
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      exclude: { type: 'string', short: 'x', multiple: true, default: [] },
      'max-files': { type: 'string', default: '5000' },
      all: { type: 'boolean', default: false },
      open: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) return console.log(HELP);
  if (positionals.length > 1) throw new Error('Pass one repo at a time.');
  const maxFiles = Number(values['max-files']);
  if (!Number.isInteger(maxFiles) || maxFiles < 1) throw new Error('--max-files needs a whole number above 0.');

  const repo = repoInfo(positionals[0] ?? '.');
  if (repo.shallow) console.error('This is a shallow clone, so the city starts partway through. Run "git fetch --unshallow" for the full story.');

  const history = await readHistory(repo.root, {
    exclude: values.exclude,
    skip: values.all ? undefined : isGenerated,
  });
  if (history.files.length === 0) throw new Error('No files to build with. Check your --exclude patterns, or add --all to keep generated files.');
  const city = buildCity(repo.name, history, { maxFiles });
  const output = resolve(values.output ?? `${repo.name}-city.html`);
  const page = await renderPage(city);
  await writeFile(output, page);

  const count = (n, noun) => `${n.toLocaleString('en')} ${noun}${n === 1 ? '' : 's'}`;
  console.log(`Built ${repo.name} from ${count(city.commits.length, 'commit')} and ${count(city.files.length, 'file')}.`);
  if (history.skipped) console.log(`Skipped ${count(history.skipped, 'generated file')}, such as lockfiles. Add --all to keep them.`);
  if (city.hidden) console.log(`Left out ${count(city.hidden, 'smaller or deleted file')}. Raise --max-files to include them.`);
  console.log(`${relative('.', output)} (${(Buffer.byteLength(page) / 1e6).toFixed(1)} MB)`);
  if (values.open) openInBrowser(output);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
