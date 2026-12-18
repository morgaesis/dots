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
