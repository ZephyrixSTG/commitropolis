const LOCKFILES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb', 'deno.lock',
  'Cargo.lock', 'Gemfile.lock', 'composer.lock', 'poetry.lock', 'Pipfile.lock', 'uv.lock', 'go.sum', 'Podfile.lock',
  'Package.resolved', 'packages.lock.json', 'pubspec.lock', 'mix.lock', 'flake.lock',
]);
const FOLDERS = new Set(['node_modules', 'vendor', 'third_party', 'bower_components', 'Pods', '__snapshots__']);
const ENDINGS = /\.(min\.(js|css|mjs)|(js|css|mjs)\.map|snap)$/;

/** True for files that tools write or copy in, rather than people. */
export function isGenerated(path) {
  const folders = path.split('/');
  const name = folders.pop();
  return LOCKFILES.has(name) || ENDINGS.test(name) || folders.some((folder) => FOLDERS.has(folder));
}
