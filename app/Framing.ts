// Fit the swarm around the orbit origin. Ignore removed dots and isolated outliers.
export function fitScale(points: Float32Array, stride: 2 | 4, width: number, height: number,
  dimensions: number, yaw = 0, pitch = 0, fourthYaw = 0, fourthPitch = 0) {
  const edge = Math.min(width, height);
  const radii: number[] = [];
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cu = Math.cos(fourthYaw), su = Math.sin(fourthYaw);
  const cv = Math.cos(fourthPitch), sv = Math.sin(fourthPitch);
  for (let i = 0; i < points.length; i += stride) {
    let x = points[i], y = points[i + 1];
    if (Math.abs(x) > 20 || Math.abs(y) > 20) continue;
    if (dimensions >= 3) {
      let z = points[i + 2];
      if (dimensions === 4) {
        const w = points[i + 3];
        const rotatedW = w * cu - x * su;
        const scale = 2.8 / (3.8 - (rotatedW * cv - y * sv));
        x = (x * cu + w * su) * scale;
        y = (y * cv + rotatedW * sv) * scale;
        z *= scale;
      }
      const rotatedZ = z * cy - x * sy;
      const scale = 3.2 / (4.2 - (rotatedZ * cp - y * sp));
      x = (x * cy + z * sy) * scale;
      y = (y * cp + rotatedZ * sp) * scale;
    }
    const radius = Math.max(Math.abs(x) * edge / width, Math.abs(y) * edge / height);
    if (Number.isFinite(radius)) radii.push(radius);
  }
  if (!radii.length) return 1;
  radii.sort((a, b) => a - b);
  const extent = radii[Math.ceil(radii.length * 0.997) - 1];
  return Math.min(6, Math.max(0.08, 0.88 / Math.max(0.01, extent)));
}

// The cloud contracts during startup. Start near its settled size instead of
// zooming into that transient minimum. Scale is relative to the short edge.
export class Framing {
  scale: number;
  private target: number;
  private streak = 0;

  constructor(dimensions: number) {
    this.scale = this.target = dimensions === 3 ? 0.94 : dimensions === 4 ? 0.86 : 0.8;
  }

  observe(fit: number) {
    // Require persistent clipping or substantial empty space. Stop tracking
    // once inside the band, even if the swarm continues to breathe.
    const ratio = fit / this.target;
    const direction = ratio < 0.84 ? -1 : ratio > 1.85 ? 1 : 0;
    this.streak = direction === Math.sign(this.streak) ? this.streak + direction : direction;
    if (this.streak <= -3 || this.streak >= 8) {
      this.target = fit;
      this.streak = 0;
    }
  }

  advance(seconds: number) {
    const rate = this.target < this.scale ? 0.8 : 0.35;
    this.scale += (this.target - this.scale) * (1 - Math.exp(-rate * seconds));
  }
}
