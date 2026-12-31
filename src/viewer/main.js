import { Camera, project } from '#viewer/camera.js';
import { Finder } from '#viewer/finder.js';
import { clamp } from '#viewer/math.js';
import { peoplePalette, topPeople } from '#viewer/people.js';
import { countAt, problemColor, problemsByFile } from '#viewer/problems.js';
import { Recorder, canRecord } from '#viewer/recorder.js';
import { Renderer } from '#viewer/renderer.js';
import { Scene } from '#viewer/scene.js';
import { Scrubber } from '#viewer/scrubber.js';
import { frameSeconds, playSeconds } from '#viewer/timeline.js';

const $ = (id) => document.getElementById(id);
const city = JSON.parse($('city-data').textContent);
const last = city.commits.length - 1;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const longDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' });
const VIDEO_SECONDS = 20; // the longest a video plays before its closing pause
const dateOf = (commit) => longDate.format(city.commits[commit][1] * 1000);
const plural = (n, noun) => `${n.toLocaleString('en')} ${noun}${n === 1 ? '' : 's'}`;

const canvas = $('city');
const tooltip = $('tooltip');
const range = $('range');

let position = 0; // a fraction of a commit, so playback speed is smooth
let playing = false;
let shown = -1;
let snap = true;
let frame = 0;
let lastTime = 0;
let recording = null; // { recorder, hold } while a video is being made

let renderer;
try {
  renderer = new Renderer(canvas, city.side);
} catch (error) {
  $('problem').textContent = error.message;
  $('problem').hidden = false;
  throw error;
}

const scene = new Scene(city);
const scrubber = new Scrubber($('activity'), city.commits);
const camera = new Camera(canvas, city.side, wake);
const labels = createLabels();

function wake() {
  if (!frame) frame = requestAnimationFrame(draw);
}

function draw(now) {
  frame = 0;
  const seconds = frameSeconds(now, lastTime);
  lastTime = now;
  let videoDone = false;
  if (playing) {
    const length = playSeconds(city.commits.length);
    position = Math.min(last, position + (seconds * last) / (recording ? Math.min(length, VIDEO_SECONDS) : length));
    if (position === last) {
      if (recording) recording.hold -= seconds;
      videoDone = recording?.hold <= 0;
      if (!recording || videoDone) setPlaying(false);
    }
  }
  showCommit(Math.floor(position));
  const moving = scene.step(seconds, now, { playing, snap: snap || calm.matches });
  snap = false;
  const flying = camera.step(seconds, calm.matches);

  if (renderer.resize()) camera.refit();
  const matrix = camera.matrix;
  renderer.render(scene, matrix);
  if (recording) captureFrame();
  if (videoDone) finishVideo();
  placeLabels(matrix);
  scrubber.draw(last ? position / last : 1);
  if (playing || moving || flying) wake();
}

function showCommit(commit) {
  if (commit === shown) return;
  shown = commit;
  scene.setCommit(commit);
  let files = 0;
  let lines = 0;
  for (const state of scene.states) {
    if (!state.standing) continue;
    files++;
    lines += state.lines;
  }
  const [hash, , author, subject, , merger] = city.commits[commit];
  $('date').textContent = dateOf(commit);
  $('size').textContent = `${plural(files, 'file')}, ${plural(lines, 'line')}`;
  $('subject').textContent = subject;
  const mergedBy = merger === undefined ? '' : `, merged by ${city.authors[merger]}`;
  $('byline').textContent = `${city.authors[author]}${mergedBy}, ${hash}`;
  range.value = commit;
  range.setAttribute('aria-valuetext', `${dateOf(commit)}: ${subject}`);
  listWorst();
  describeSelection();
}

function setPlaying(next) {
  playing = next;
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('play').classList.toggle('playing', playing);
  lastTime = performance.now();
  wake();
}

function togglePlay() {
  cancelVideo();
  if (!playing && position >= last) position = 0;
  setPlaying(!playing);
}

function goTo(commit) {
  cancelVideo();
  position = Math.min(last, Math.max(0, commit));
  setPlaying(false);
}

/**
 * Chooses which folders to name. Starts with the whole city and splits any
 * district covering more than a tenth of it, so one giant folder such as src/
 * gives way to the folders inside it.
 */
function namedDistricts() {
  const area = ({ rect }) => rect[2] * rect[3];
  const [whole, ...rest] = city.districts;
  const split = (parent) => {
    const prefix = parent === whole ? '' : `${parent.path}/`;
    const children = rest.filter((d) => d.depth === parent.depth + 1 && d.path.startsWith(prefix));
    if (parent !== whole && (children.length === 0 || area(parent) < area(whole) / 10)) return [parent];
    return children.flatMap(split);
  };
  return split(whole);
}

/** The shortest ending of a path that no other path shares: "utils", or "test/utils". */
function shortName(path, paths) {
  const parts = path.split('/');
  for (let i = parts.length - 1; i > 0; i--) {
    const ending = parts.slice(i).join('/');
    if (!paths.some((other) => other !== path && `/${other}`.endsWith(`/${ending}`))) return ending;
  }
  return path;
}

function createLabels() {
  const named = namedDistricts();
  const paths = named.map((district) => district.path);
  return named
    .sort((a, b) => b.rect[2] * b.rect[3] - a.rect[2] * a.rect[3])
    .slice(0, 30)
    .map(({ path, rect }) => {
      const element = document.createElement('span');
      element.textContent = shortName(path, paths);
      $('labels').append(element);
      const files = city.files.flatMap((file, i) => (file.path.startsWith(`${path}/`) ? [i] : []));
      return { element, rect, files };
    });
}

function placeLabels(matrix) {
  const { clientWidth, clientHeight } = canvas;
  const taken = [];
  for (const { element, rect, files } of labels) {
    const tallest = files.reduce((most, i) => Math.max(most, scene.heights[i]), 0);
    const point = tallest > 0.1 && project(matrix, [rect[0], tallest + 2, rect[1]], clientWidth, clientHeight);
    let visible = false;
    if (point) {
      const half = element.textContent.length * 4 + 8;
      const onScreen = point[0] >= 0 && point[0] <= clientWidth;
      const x = onScreen ? clamp(point[0], half, clientWidth - half) : point[0]; // keeps names whole at the edges
      const box = [x - half, point[1] - 11, x + half, point[1] + 11];
      visible = !taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      if (visible) {
        taken.push(box);
        element.style.transform = `translate(${x}px, ${point[1]}px) translate(-50%, -50%)`;
      }
    }
    element.style.visibility = visible ? 'visible' : 'hidden';
  }
}

/** Where the most issues have been fixed, as of the commit on screen. */
function listWorst() {
  if ($('issues-key').hidden) return;
  const worst = problems
    .map((issues, index) => ({ index, count: scene.states[index].standing ? countAt(issues, shown) : 0 }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  worstButtons.forEach((button, rank) => {
    const entry = worst[rank];
    button.parentElement.hidden = !entry;
    if (!entry) return;
    const { path } = city.files[entry.index];
    button.dataset.index = entry.index;
    button.title = path;
    button.firstChild.textContent = path.slice(path.lastIndexOf('/') + 1);
    button.lastChild.textContent = entry.count;
  });
}

function describeIssues(index) {
  const count = countAt(problems[index], shown);
  $('details-issues').hidden = count === 0;
  $('issue-count').textContent = `${plural(count, 'issue')} fixed here`;
  $('issue-list').replaceChildren(...problems[index].slice(0, count).reverse().map((issue) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = `https://github.com/${city.github}/issues/${issue.number}`;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = issue.title;
    const note = document.createElement('span');
    const days = Math.floor((city.commits[issue.commit][1] - issue.opened) / 86400);
    note.textContent = `${issue.bug ? 'Bug ' : ''}#${issue.number}, fixed ${days ? `after ${plural(days, 'day')}` : 'the same day'}`;
    item.append(link, note);
    return item;
  }));
}

const sizeOf = (index) => (city.files[index].binary ? 'Binary file' : plural(scene.states[index].lines, 'line'));

function select(index) {
  scene.selected = index;
  describeSelection();
  wake();
}

function describeSelection() {
  const index = scene.selected;
  $('details').hidden = index < 0;
  if (index < 0) return;
  const { path } = city.files[index];
  const state = scene.states[index];
  describeIssues(index);
  const slash = path.lastIndexOf('/') + 1;
  $('details-name').textContent = path.slice(slash);
  $('details-folder').textContent = path.slice(0, slash);
  $('details-history').hidden = state.touched < 0;
  if (state.touched < 0) {
    $('details-size').textContent = 'Not built yet';
    return;
  }
  const subject = city.commits[state.touched][3];
  const author = city.files[index].by[state.changes - 1];
  const verb = state.standing ? 'changed' : 'touched';
  $('details-size').textContent = `${state.standing ? sizeOf(index) : 'Deleted'}, ${verb} ${plural(state.changes, 'time')}`;
  $('details-subject').textContent = subject;
  $('details-byline').textContent = `${city.authors[author]}, ${dateOf(state.touched)}`;
}

function pickAt(event) {
  const box = canvas.getBoundingClientRect();
  return scene.pick(camera.eye, camera.ray(event.clientX - box.left, event.clientY - box.top));
}

canvas.addEventListener('pointermove', (event) => {
  const index = camera.busy || event.pointerType === 'touch' ? -1 : pickAt(event);
  tooltip.hidden = index < 0;
  canvas.style.cursor = index < 0 ? '' : 'pointer';
  if (index < 0) return;
  $('tooltip-path').textContent = city.files[index].path;
  $('tooltip-size').textContent = sizeOf(index);
  const x = Math.min(event.clientX + 14, innerWidth - tooltip.offsetWidth - 8);
  const y = Math.min(event.clientY + 16, innerHeight - tooltip.offsetHeight - 8);
  tooltip.style.transform = `translate(${x}px, ${y}px)`;
});
canvas.addEventListener('pointerleave', () => { tooltip.hidden = true; });
canvas.addEventListener('click', (event) => { if (!camera.dragged) select(pickAt(event)); });
canvas.addEventListener('dblclick', () => camera.reset());

$('play').addEventListener('click', togglePlay);
$('close').addEventListener('click', () => select(-1));
function download(blob, extension) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${city.name}-${city.commits[shown][0]}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

$('save').addEventListener('click', () => {
  // Drawn again here because the browser clears the canvas after showing it.
  renderer.render(scene, camera.matrix);
  canvas.toBlob((blob) => download(blob, 'png'));
});

// Video: plays the whole history once and records it.
function startVideo() {
  const recorder = new Recorder(canvas, getComputedStyle(document.body).fontFamily);
  recorder.start();
  recording = { recorder, hold: 2 }; // seconds to rest on the finished city
  position = 0;
  snap = true;
  setPlaying(true);
}

function captureFrame() {
  const progress = last ? position / last : 1;
  recording.recorder.capture({
    name: city.name, date: $('date').textContent, size: $('size').textContent, progress,
  });
  $('video').textContent = `Cancel video (${Math.floor(progress * 100)}%)`;
}

async function finishVideo() {
  const { recorder } = recording;
  endVideo();
  const { blob, extension } = await recorder.finish();
  download(blob, extension);
}

function cancelVideo() {
  if (!recording) return;
  recording.recorder.finish(); // the result is dropped
  endVideo();
}

function endVideo() {
  recording = null;
  $('video').textContent = 'Save video';
}

$('video').hidden = !canRecord();
$('video').addEventListener('click', () => {
  if (!recording) return startVideo();
  cancelVideo();
  setPlaying(false);
});

// Other ways to colour the city: by author, or by issues fixed.
const people = topPeople(city);
let focus = null;
const problems = problemsByFile(city);
const mostProblems = problems.reduce((most, issues) => Math.max(most, issues.length), 0);
const worstButtons = Array.from({ length: 5 }, () => {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.append(document.createElement('span'), document.createElement('b'));
  button.addEventListener('click', () => visit(Number(button.dataset.index)));
  item.append(button);
  $('worst').append(item);
  return button;
});
$('most-issues').textContent = mostProblems;
if (!mostProblems) for (const element of [$('by-issues'), $('by-issues').nextElementSibling]) element.remove();

function recolor() {
  const byPeople = $('by-people').checked;
  const byIssues = $('by-issues')?.checked ?? false;
  $('recent-key').hidden = byPeople || byIssues;
  $('issues-key').hidden = !byIssues;
  $('people-key').hidden = !byPeople;
  $('reading').hidden = byPeople || byIssues; // makes room for the names
  scene.palette = null;
  if (byPeople) {
    const colorOf = peoplePalette(people, focus);
    scene.palette = (index, { changes }) => colorOf(city.files[index].by[changes - 1]);
  } else if (byIssues) {
    scene.palette = (index) => problemColor(countAt(problems[index], shown), mostProblems);
    if (shown >= 0) listWorst();
  }
  wake();
}

$('people-key').prepend(...people.map(({ author, name, color }) => {
  const item = document.createElement('li');
  const button = document.createElement('button');
  const swatch = document.createElement('i');
  swatch.style.background = color;
  button.append(swatch, name);
  button.ariaPressed = 'false';
  button.addEventListener('click', () => {
    focus = focus === author ? null : author;
    for (const other of $('people-key').querySelectorAll('button')) {
      other.ariaPressed = String(other === button && focus !== null);
    }
    recolor();
  });
  item.append(button);
  return item;
}));
$('others').hidden = city.authors.length <= people.length;
for (const choice of ['by-recent', 'by-people', 'by-issues']) $(choice)?.addEventListener('change', recolor);
recolor();

function visit(index) {
  select(index);
  const [x, z] = city.files[index].lot;
  camera.flyTo(x, z, scene.heights[index]);
}

new Finder($('search'), $('matches'), city.files, {
  isStanding: (index) => scene.states[index].standing,
  onPick: visit,
});

range.max = last;
range.addEventListener('input', () => goTo(Number(range.value)));
addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target === $('search')) return;
  if (event.key === 'Escape') return select(-1);
  if (event.key === '/') {
    event.preventDefault();
    return $('search').focus();
  }
  if (event.target.matches('button, input[type="radio"]')) return;
  if (event.key === ' ') {
    event.preventDefault();
    togglePlay();
  } else if (event.target !== range && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    goTo(Math.floor(position) + (event.key === 'ArrowLeft' ? -1 : 1));
  }
});
// The hint has done its job once someone touches anything.
for (const type of ['pointerdown', 'wheel', 'keydown']) {
  addEventListener(type, () => { $('hint').hidden = true; }, { once: true, passive: true });
}

canvas.addEventListener('webglcontextlost', () => {
  $('problem').textContent = 'The graphics stopped working. Reload the page to bring the city back.';
  $('problem').hidden = false;
});
new ResizeObserver(wake).observe(canvas);

/** "#end" opens the finished city; "#<commit hash>" opens it at that commit. */
function openFromLink() {
  const wanted = location.hash.slice(1);
  if (!wanted) return false;
  const found = wanted.length >= 4 ? city.commits.findIndex(([hash]) => hash.startsWith(wanted) || wanted.startsWith(hash)) : -1;
  if (wanted !== 'end' && found < 0) return false;
  goTo(wanted === 'end' ? last : found);
  return true;
}
addEventListener('hashchange', openFromLink);

$('name').textContent = city.name;
if (!openFromLink()) {
  if (calm.matches || last === 0) goTo(last);
  else setPlaying(true);
}
