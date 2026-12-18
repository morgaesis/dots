export type PointerPoint = {
  x: number;
  y: number;
};

export type PointerTargetRect = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export function isPointerHeadingToRect(
  origin: PointerPoint,
  current: PointerPoint,
  target: PointerTargetRect,
  padding = 12,
) {
  if (origin.y >= target.top || current.y < origin.y - padding) return false;
  if (current.y > target.bottom + padding) return false;

  const verticalDistance = Math.max(1, target.top - origin.y);
  const progress = Math.min(1, Math.max(0, (current.y - origin.y) / verticalDistance));
  const leftEdge = origin.x + (target.left - origin.x) * progress - padding;
  const rightEdge = origin.x + (target.right - origin.x) * progress + padding;

  return current.x >= leftEdge && current.x <= rightEdge;
}
