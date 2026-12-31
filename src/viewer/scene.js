import { clamp, lerp, rayBox } from '#viewer/math.js';
import { heatAt, heightFor, stateAt } from '#viewer/timeline.js';

export const FLOATS_PER_BOX = 11; // x y z, width height depth, yaw, r g b, kind
const PLAIN = 0;
const BUILDING = 1;

const GROUND = [0.765, 0.851, 0.871];
const DISTRICTS = [[0.66, 0.75, 0.78], [0.72, 0.8, 0.825], [0.77, 0.84, 0.86], [0.81, 0.87, 0.885]];
const PLASTER = [0.955, 0.945, 0.92];
const PEACH = [0.965, 0.68, 0.44];
const BRICK = [0.87, 0.21, 0.31];
const INK = [0.09, 0.2, 0.31];
const CRANE = [0.97, 0.73, 0.05];

const MAX_CRANES = 6;
const CRANE_BOXES = 7;
const CRANE_MOVE_MS = 700; // cranes relocate at most this often, or fast playback strobes

const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const paint = (heat) => (heat < 0.45 ? mix(PLASTER, PEACH, heat / 0.45) : mix(PEACH, BRICK, (heat - 0.45) / 0.55));

/** Holds the city's current shape and writes it out as a list of boxes. */
export class Scene {
  constructor(city) {
    const count = city.files.length;
    this.city = city;
    this.states = new Array(count);
    this.heights = new Float32Array(count);
    this.heats = new Float32Array(count);
    this.cranes = new Float32Array(count); // how far up each file's crane is, 0 to 1
    this.craneSites = new Set();
    this.cranesMovedAt = -Infinity;
    this.selected = -1;
    this.palette = null; // set to colour by author instead of by recency
    this.commit = -1;
    const boxes = 1 + city.districts.length + count * (1 + CRANE_BOXES);
    this.data = new Float32Array(boxes * FLOATS_PER_BOX);
    this.boxCount = 0;
  }

  setCommit(commit) {
    if (commit === this.commit) return;
    this.commit = commit;
    this.city.files.forEach((file, i) => { this.states[i] = stateAt(file.events, commit); });
  }

  /** Eases towards the current commit. Returns true while anything still moves. */
  step(seconds, now, { playing, snap }) {
    const total = this.city.commits.length;
    const ease = snap ? 1 : 1 - Math.exp(-seconds * 9);
    if (!playing || now - this.cranesMovedAt > CRANE_MOVE_MS) {
      this.craneSites = this.#pickCraneSites(total);
      this.cranesMovedAt = now;
    }
    let moving = false;
    const approach = (list, i, target) => {
      const gap = target - list[i];
      if (Math.abs(gap) < 0.004) list[i] = target;
      else {
        list[i] += gap * ease;
        moving = true;
      }
    };
    for (let i = 0; i < this.states.length; i++) {
      const state = this.states[i];
      approach(this.heights, i, state.standing ? heightFor(state.lines) : 0);
      approach(this.heats, i, heatAt(state.touched, this.commit, total));
      approach(this.cranes, i, this.craneSites.has(i) ? 1 : 0);
    }
    this.#write();
    return moving;
  }

  #pickCraneSites(total) {
    const sites = [];
    this.states.forEach((state, i) => {
      if (state.standing && heatAt(state.touched, this.commit, total) > 0.4) sites.push(i);
    });
    sites.sort((a, b) => this.states[b].touched - this.states[a].touched || this.states[b].lines - this.states[a].lines);
    return new Set(sites.slice(0, MAX_CRANES));
  }

  #write() {
    this.boxCount = 0;
    const { files, districts, side } = this.city;
    this.#box(0, -1.2, 0, side * 14, 1, side * 14, 0, GROUND, PLAIN);
    for (const { rect: [x, z, w, d], depth } of districts) {
      const level = Math.min(depth, DISTRICTS.length - 1);
      const top = Math.min(depth, 8) * 0.12;
      this.#box(x, -0.2, z, w, 0.2 + top, d, 0, DISTRICTS[level], PLAIN);
    }
    for (let i = 0; i < files.length; i++) {
      const height = this.heights[i];
      const [x, z, w, d] = files[i].lot;
      if (height < 0.02) {
        // Mark the empty lot, so finding a deleted file still leads somewhere.
        if (i === this.selected) this.#box(x, 0, z, w, 1.1, d, 0, INK, PLAIN);
        continue;
      }
      this.#box(x, 0, z, w, height + 0.3, d, 0, this.#color(i), BUILDING);
      if (this.cranes[i] > 0.02) this.#crane(i, x, z, w, d, height);
    }
  }

  #color(i) {
    if (i === this.selected) return INK;
    if (!this.palette) return paint(this.heats[i]);
    return this.palette(this.city.files[i].by[this.states[i].changes - 1]);
  }

  #crane(i, x, z, w, d, height) {
    // Cranes also grow with the city, so they stay visible from far away.
    const s = Math.max(clamp(Math.min(w, d) / 3.2, 0.7, 2.4), this.city.side / 120);
    const up = this.cranes[i];
    const px = x + w / 2 + 0.3 * s;
    const pz = z + d / 2 + 0.3 * s;
    const top = (height + 3.4 * s) * up;
    const reach = (w + 2.6 * s) * up;
    const yaw = i * 2.4 + this.commit * 0.12; // swings as the timeline moves
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const along = (t, y, length, tall, wide, color) =>
      this.#box(px + cos * t, y, pz - sin * t, length, tall, wide, yaw, color, PLAIN);
    along(0, 0, 0.26 * s, top + 0.7 * s, 0.26 * s, CRANE);
    along(reach * 0.5, top, reach, 0.2 * s, 0.2 * s, CRANE);
    along(-reach * 0.2, top, reach * 0.4, 0.2 * s, 0.2 * s, CRANE);
    along(-reach * 0.36, top - 0.4 * s, 0.5 * s, 0.6 * s, 0.45 * s, INK);
    along(0.32 * s, top - 0.45 * s, 0.42 * s, 0.45 * s, 0.4 * s, PLASTER);
    along(reach * 0.75, top - 1.7 * s, 0.05 * s, 1.7 * s, 0.05 * s, INK);
    along(reach * 0.75, top - 2 * s, 0.6 * s, 0.3 * s, 0.3 * s, BRICK);
  }

  #box(x, y, z, w, h, d, yaw, color, kind) {
    const at = this.boxCount++ * FLOATS_PER_BOX;
    const data = this.data;
    data[at] = x; data[at + 1] = y; data[at + 2] = z;
    data[at + 3] = w; data[at + 4] = h; data[at + 5] = d;
    data[at + 6] = yaw;
    data[at + 7] = color[0]; data[at + 8] = color[1]; data[at + 9] = color[2];
    data[at + 10] = kind;
  }

  /** Index of the nearest building a ray hits, or -1. */
  pick(origin, direction) {
    let nearest = Infinity;
    let hit = -1;
    this.city.files.forEach(({ lot: [x, z, w, d] }, i) => {
      if (this.heights[i] < 0.02) return;
      const distance = rayBox(origin, direction, [x - w / 2, 0, z - d / 2], [x + w / 2, this.heights[i] + 0.3, z + d / 2]);
      if (distance < nearest) {
        nearest = distance;
        hit = i;
      }
    });
    return hit;
  }
}
