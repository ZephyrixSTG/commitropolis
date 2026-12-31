const FORMATS = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
const FULL_HD = [1920, 1080];
const FRAMES_PER_SECOND = 30;

export const canRecord = () => 'MediaRecorder' in window && 'captureStream' in HTMLCanvasElement.prototype;

/**
 * Records the city to a video. The title and date are page text, which a
 * canvas recording would miss, so each frame is copied to a hidden canvas
 * and the text is drawn on top.
 */
export class Recorder {
  constructor(source, font) {
    this.source = source;
    this.font = font;
    const scale = Math.min(1, FULL_HD[0] / source.width, FULL_HD[1] / source.height);
    this.canvas = document.createElement('canvas');
    // Video encoders want even sizes.
    this.canvas.width = Math.floor((source.width * scale) / 2) * 2;
    this.canvas.height = Math.floor((source.height * scale) / 2) * 2;
    this.ink = this.canvas.getContext('2d');
    this.chunks = [];
    this.media = new MediaRecorder(this.canvas.captureStream(FRAMES_PER_SECOND), {
      mimeType: FORMATS.find((type) => MediaRecorder.isTypeSupported(type)),
      videoBitsPerSecond: 5e6,
    });
    this.media.addEventListener('dataavailable', (event) => this.chunks.push(event.data));
  }

  start() { this.media.start(); }

  /** Call straight after the city is drawn, while its pixels are still there. */
  capture({ name, date, size, progress }) {
    const { ink, canvas: { width, height } } = this;
    const unit = Math.min(width, height * 1.6) / 100;
    ink.drawImage(this.source, 0, 0, width, height);
    ink.textBaseline = 'top';
    const write = (text, weight, scale, color, y) => {
      ink.font = `${weight} ${scale * unit}px ${this.font}`;
      ink.fillStyle = color;
      ink.fillText(text, 3 * unit, y * unit, width - 6 * unit);
    };
    write(name, 700, 4, '#17334f', 2.6);
    write(date, 400, 2, '#17334f', 7.6);
    write(size, 400, 1.5, '#3d5a70', 10.4);
    const bar = [3 * unit, height - 3.4 * unit, width - 6 * unit, 0.45 * unit];
    ink.fillStyle = '#8eaab5';
    ink.fillRect(...bar);
    ink.fillStyle = '#de364f';
    ink.fillRect(bar[0], bar[1], bar[2] * progress, bar[3]);
  }

  /** Stops, and returns the finished file with its extension. */
  async finish() {
    const stopped = new Promise((resolve) => { this.media.addEventListener('stop', resolve); });
    this.media.stop();
    await stopped;
    const type = this.media.mimeType.split(';')[0];
    return { blob: new Blob(this.chunks, { type }), extension: type.split('/')[1] };
  }
}
