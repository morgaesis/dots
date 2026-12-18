// Each of four axes has eight edges, one for each sign choice on the other axes.
export function edgePoint(edge: number, progress: number) {
  const axis = Math.floor(edge / 8);
  const point = [];
  for (let i = 0; i < 4; i++) {
    const bit = i < axis ? i : i - 1;
    const coordinate = i === axis ? 2 * progress - 1 : (edge >> bit) & 1 ? 1 : -1;
    point.push(coordinate * 1.05);
  }
  return point;
}
