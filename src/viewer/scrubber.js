const BAR = 3;
const GAP = 1;
const CHART_HEIGHT = 40;
const DAY = 86400;

const FORMATS = {
  year: new Intl.DateTimeFormat('en', { year: 'numeric' }),
  month: new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric' }),
  day: new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' }),
};

/** Draws how much changed over time, with the played part in ink. */
export class Scrubber {
  constructor(canvas, commits) {
    this.canvas = canvas;
    this.commits = commits;
    const span = commits.at(-1)[1] - commits[0][1];
    this.format = FORMATS[span > 900 * DAY ? 'year' : span > 60 * DAY ? 'month' : 'day'];
  }

  draw(progress) {
    const { canvas, commits } = this;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = devicePixelRatio;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      this.#measure(width);
    }
    const ink = canvas.getContext('2d');
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    ink.clearRect(0, 0, width, height);
    const playhead = progress * width;
    this.bars.forEach((level, i) => {
      const x = i * (BAR + GAP);
      const tall = 2 + level * (CHART_HEIGHT - 2);
      ink.fillStyle = x <= playhead ? '#17334f' : '#8eaab5';
      ink.fillRect(x, CHART_HEIGHT - tall, BAR, tall);
    });
    ink.fillStyle = '#de364f';
    ink.fillRect(Math.min(width - 2, Math.max(0, playhead - 1)), 0, 2, CHART_HEIGHT + 4);

    ink.fillStyle = '#3d5a70';
    ink.font = this.font;
    for (const [label, x] of this.dates) ink.fillText(label, x, CHART_HEIGHT + 17);
  }

  /** Works out bars and date labels once per size, not once per frame. */
  #measure(width) {
    const count = Math.max(1, Math.floor((width + GAP) / (BAR + GAP)));
    const sums = new Float64Array(count);
    const last = Math.max(1, this.commits.length - 1);
    this.commits.forEach(([, , , , changed], i) => {
      sums[Math.min(count - 1, Math.floor((i / last) * count))] += changed;
    });
    // Cube root keeps quiet weeks visible next to one enormous import.
    const levels = Array.from(sums, Math.cbrt);
    const most = Math.max(...levels, 1);
    this.bars = levels.map((level) => level / most);

    const ink = this.canvas.getContext('2d');
    this.font = `12px ${getComputedStyle(this.canvas).fontFamily}`;
    ink.font = this.font;
    this.dates = [];
    let free = 0;
    let previous = '';
    let latest = -Infinity;
    this.commits.forEach(([, time], i) => {
      if (time <= latest) return; // commit dates can run backwards
      latest = time;
      const label = this.format.format(time * 1000);
      if (label === previous) return;
      previous = label;
      const x = (i / last) * width;
      const wide = ink.measureText(label).width;
      if (x < free || x + wide > width) return;
      this.dates.push([label, x]);
      free = x + wide + 18;
    });
  }
}
