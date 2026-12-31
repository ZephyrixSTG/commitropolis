import { readFile } from 'node:fs/promises';

const viewer = (file) => readFile(new URL(`./viewer/${file}`, import.meta.url), 'utf8');
const MODULES = [
  'math.js', 'timeline.js', 'scene.js', 'renderer.js', 'camera.js', 'scrubber.js', 'people.js', 'problems.js',
  'search.js', 'finder.js', 'recorder.js', 'main.js',
];

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Commit subjects can contain "</script>", so no "<" may survive into the page. */
export const embedJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

/**
 * Packs the viewer and its data into one HTML file. Each module becomes a
 * data: URL in an import map, so the browser resolves the same "#viewer/..."
 * names that Node resolves through package.json. No bundler needed.
 */
export async function renderPage(city) {
  const [template, style, ...sources] = await Promise.all(['index.html', 'style.css', ...MODULES].map(viewer));
  const imports = Object.fromEntries(MODULES.map((name, i) => [
    `#viewer/${name}`,
    `data:text/javascript;base64,${Buffer.from(sources[i]).toString('base64')}`,
  ]));
  const slots = {
    TITLE: escapeHtml(city.name),
    STYLE: style,
    IMPORTS: embedJson({ imports }),
    CITY: embedJson(city),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, slot) => slots[slot]);
}
