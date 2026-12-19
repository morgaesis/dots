// The scale is relative to the canvas short edge. Only user input changes it.
export class Framing {
  readonly initial: number;
  scale: number;
  private target: number;

  constructor(initial: number) {
    this.initial = this.scale = this.target = initial;
  }

  scroll(pixels: number) {
    this.target = Math.max(0.02, Math.min(32, this.target * Math.exp(-pixels * 0.0015)));
  }

  reset() {
    this.target = this.initial;
  }

  advance(seconds: number) {
    if (this.scale === this.target) return this.scale;
    const remaining = Math.log(this.target / this.scale);
    this.scale = Math.abs(remaining) < 0.0001
      ? this.target
      : this.scale * Math.exp(remaining * (1 - Math.exp(-18 * seconds)));
    return this.scale;
  }
}
