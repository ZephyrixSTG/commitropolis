const STREET = [3.2, 1.8, 1.1, 0.7]; // half-gap around a district, by depth
const MAX_ASPECT = 1.6;

/**
 * Plans the city: folders become districts, files become lots.
 *
 * Lots are sized by the largest a file has ever been, and every file that ever
 * existed keeps its lot. Nothing moves as the timeline plays, and a deleted
 * file leaves a vacant lot behind.
 */
export function planCity(files) {
  const root = collapse(buildTree(files));
  const side = Math.sqrt(root.weight) * 1.35 + STREET[0] * 2;
  const lots = new Array(files.length);
  const districts = [];

  const place = (node, rect, depth, prefix) => {
    if (node.file !== undefined) {
      lots[node.file] = buildingOn(rect);
      return;
    }
    const path = [prefix, node.name].filter(Boolean).join('/');
    const gap = depth === 0 ? 0 : Math.min(STREET[Math.min(depth, STREET.length) - 1], Math.min(rect.w, rect.d) * 0.06);
    const plot = inset(rect, gap);
    districts.push({ path, depth, rect: toArray(plot) });
    const inner = inset(plot, gap * 0.5);
    const children = [...node.children.values()].sort((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : 1));
    squarify(children, inner).forEach((childRect, i) => place(children[i], childRect, depth + 1, path));
  };
  place(root, { x: -side / 2, z: -side / 2, w: side, d: side }, 0, '');
  return { side, lots, districts };
}

function buildTree(files) {
  const root = { name: '', weight: 0, children: new Map() };
  files.forEach((file, index) => {
    const weight = 3 + Math.sqrt(file.peak);
    const parts = file.path.split('/');
    const leaf = parts.pop();
    let node = root;
    node.weight += weight;
    for (const part of parts) {
      const key = `${part}/`;
      if (!node.children.has(key)) node.children.set(key, { name: part, weight: 0, children: new Map() });
      node = node.children.get(key);
      node.weight += weight;
    }
    // Two files can end their lives at the same path, so the index keeps keys unique.
    node.children.set(`${leaf}\0${index}`, { name: leaf, weight, file: index });
  });
  return root;
}

/** Folds chains of single-folder folders (src/main/java) into one district. */
function collapse(node) {
  if (!node.children) return node;
  for (const [key, child] of node.children) node.children.set(key, collapse(child));
  if (node.name && node.children.size === 1) {
    const [only] = node.children.values();
    if (only.children) return { ...only, name: `${node.name}/${only.name}` };
  }
  return node;
}

/** Squarified treemap (Bruls, Huizing and van Wijk): fills rows while they get squarer. */
export function squarify(items, rect) {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  const scale = (rect.w * rect.d) / total;
  const out = [];
  let { x, z, w, d } = rect;
  let start = 0;
  while (start < items.length) {
    const short = Math.min(w, d);
    let end = start;
    let area = 0;
    let best = Infinity;
    while (end < items.length) {
      const next = area + items[end].weight * scale;
      const thickness = next / short;
      const longest = (items[start].weight * scale) / thickness; // items are sorted, largest first
      const shortest = (items[end].weight * scale) / thickness;
      const worst = Math.max(longest / thickness, thickness / shortest);
      if (worst > best) break;
      best = worst;
      area = next;
      end++;
    }
    const thickness = area / short;
    let offset = 0;
    for (let i = start; i < end; i++) {
      const length = (items[i].weight * scale) / thickness;
      out.push(w >= d
        ? { x, z: z + offset, w: thickness, d: length }
        : { x: x + offset, z, w: length, d: thickness });
      offset += length;
    }
    if (w >= d) { x += thickness; w -= thickness; } else { z += thickness; d -= thickness; }
    start = end;
  }
  return out;
}

const inset = (r, by) => ({ x: r.x + by, z: r.z + by, w: r.w - by * 2, d: r.d - by * 2 });
const round = (n) => Math.round(n * 100) / 100;
/** Centre x, centre z, width, depth. */
const toArray = (r) => [r.x + r.w / 2, r.z + r.d / 2, r.w, r.d].map(round);

function buildingOn(rect) {
  let w = rect.w * 0.78;
  let d = rect.d * 0.78;
  w = Math.min(w, d * MAX_ASPECT);
  d = Math.min(d, w * MAX_ASPECT);
  return [rect.x + rect.w / 2, rect.z + rect.d / 2, w, d].map(round);
}
