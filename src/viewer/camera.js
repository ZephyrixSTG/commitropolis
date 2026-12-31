import { clamp, cross, lerp, lookAt, multiply, normalize, perspective, sub } from '#viewer/math.js';

const FOV = (30 * Math.PI) / 180;
const LIFT = 0.13; // on wide screens, draws the city above centre to clear the timeline

/** Orbits the city. Drag to turn, right-drag or shift-drag to slide, scroll or pinch to zoom. */
export class Camera {
  constructor(canvas, side, onChange) {
    this.canvas = canvas;
    this.side = side;
    this.onChange = onChange;
    this.pointers = new Map();
    this.dragged = false;
    this.reset();

    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      this.goal = null;
      if (this.pointers.size === 0) this.dragged = false;
      this.pointers.set(event.pointerId, [event.clientX, event.clientY]);
      this.travel = 0;
    });
    canvas.addEventListener('pointermove', (event) => this.#move(event));
    for (const type of ['pointerup', 'pointercancel']) {
      canvas.addEventListener(type, (event) => this.pointers.delete(event.pointerId));
    }
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.goal = null;
      const lines = event.deltaMode === 1 ? 16 : 1;
      this.zoom(Math.exp(event.deltaY * lines * 0.0012));
    }, { passive: false });
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  get busy() { return this.pointers.size > 0; }

  reset() {
    this.moved = false;
    this.turn = 0.72;
    this.tilt = 0.56;
    this.target = [0, 0, 0];
    this.goal = null;
    const aspect = this.canvas.clientWidth / this.canvas.clientHeight || 1;
    this.distance = (this.side * 0.55 + 6) / Math.tan(FOV / 2) / Math.min(1, aspect * 0.8);
    this.onChange();
  }

  /** After a resize, frames the city again unless the view has been changed. */
  refit() {
    if (!this.moved) this.reset();
  }

  /** Heads for a building, stopping where all of it is in view. */
  flyTo(x, z, height) {
    this.moved = true;
    this.goal = { target: [x, height * 0.45, z], distance: Math.min(this.distance, Math.max(34, this.side * 0.25) + height * 3) };
    this.onChange();
  }

  /** Moves along a flight. Returns true while still travelling. */
  step(seconds, snap) {
    if (!this.goal) return false;
    const { target, distance } = this.goal;
    const ease = snap ? 1 : 1 - Math.exp(-seconds * 4);
    this.target = this.target.map((n, i) => lerp(n, target[i], ease));
    this.distance = lerp(this.distance, distance, ease);
    const left = Math.hypot(...sub(target, this.target)) + Math.abs(distance - this.distance);
    if (left < 0.05) this.goal = null;
    return this.goal !== null;
  }

  zoom(factor) {
    this.moved = true;
    this.distance = clamp(this.distance * factor, 6, this.side * 6 + 40);
    this.onChange();
  }

  #move(event) {
    const last = this.pointers.get(event.pointerId);
    if (!last) return;
    const next = [event.clientX, event.clientY];
    const [dx, dy] = [next[0] - last[0], next[1] - last[1]];
    this.travel += Math.hypot(dx, dy);
    if (this.travel > 4) this.dragged = this.moved = true;

    if (this.pointers.size === 2) {
      const other = [...this.pointers].find(([id]) => id !== event.pointerId)[1];
      const gap = (point) => Math.hypot(point[0] - other[0], point[1] - other[1]) || 1;
      this.zoom(gap(last) / gap(next));
      this.#slide(dx / 2, dy / 2);
    } else if (event.buttons & 2 || event.shiftKey) {
      this.#slide(dx, dy);
    } else {
      this.turn -= dx * 0.006;
      this.tilt = clamp(this.tilt + dy * 0.005, 0.08, 1.5);
    }
    this.pointers.set(event.pointerId, next);
    this.onChange();
  }

  #slide(dx, dy) {
    const unit = (2 * this.distance * Math.tan(FOV / 2)) / this.canvas.clientHeight;
    const [cos, sin] = [Math.cos(this.turn), Math.sin(this.turn)];
    const limit = this.side;
    const forward = dy / Math.max(0.3, Math.sin(this.tilt));
    this.target[0] = clamp(this.target[0] - (dx * cos + forward * sin) * unit, -limit, limit);
    this.target[2] = clamp(this.target[2] + (dx * sin - forward * cos) * unit, -limit, limit);
  }

  get lift() { return this.canvas.clientWidth > this.canvas.clientHeight ? LIFT : 0; }

  get eye() {
    const flat = Math.cos(this.tilt) * this.distance;
    return [
      this.target[0] + Math.sin(this.turn) * flat,
      this.target[1] + Math.sin(this.tilt) * this.distance,
      this.target[2] + Math.cos(this.turn) * flat,
    ];
  }

  get matrix() {
    const aspect = this.canvas.clientWidth / this.canvas.clientHeight;
    const lens = perspective(FOV, aspect, this.distance * 0.02 + 0.2, this.distance + this.side * 12);
    lens[9] = -this.lift;
    return multiply(lens, lookAt(this.eye, this.target));
  }

  /** Direction from the eye through a point on the canvas, in CSS pixels. */
  ray(x, y) {
    const { clientWidth, clientHeight } = this.canvas;
    const reach = Math.tan(FOV / 2);
    const right = ((x / clientWidth) * 2 - 1) * reach * (clientWidth / clientHeight);
    const up = (1 - (y / clientHeight) * 2 - this.lift) * reach;
    const ahead = normalize(sub(this.target, this.eye));
    const side = normalize(cross(ahead, [0, 1, 0]));
    const top = cross(side, ahead);
    return normalize([0, 1, 2].map((i) => ahead[i] + side[i] * right + top[i] * up));
  }
}

/** Projects a point to CSS pixels, or null when it is behind the camera. */
export function project(matrix, [x, y, z], width, height) {
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  if (w <= 0) return null;
  const px = (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / w;
  const py = (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / w;
  return [((px + 1) / 2) * width, ((1 - py) / 2) * height];
}
