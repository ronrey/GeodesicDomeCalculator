// Small, allocation-friendly 3-vector helpers. Vectors are plain [x, y, z] arrays.

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (v, s) => [v[0] * s, v[1] * s, v[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (v) => Math.hypot(v[0], v[1], v[2]);
export const distance = (a, b) => length(sub(a, b));
export const lerp = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export function normalize(v) {
  const n = length(v);
  return n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0];
}

export function centroid(points) {
  const sum = points.reduce((acc, p) => add(acc, p), [0, 0, 0]);
  return scale(sum, 1 / points.length);
}

/** Angle between two vectors, in radians, clamped against rounding. */
export function angleBetween(a, b) {
  const d = dot(normalize(a), normalize(b));
  return Math.acos(Math.max(-1, Math.min(1, d)));
}

/** Newell's method: area-weighted normal of a planar (or nearly planar) polygon. */
export function polygonNormal(points) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [nx, ny, nz];
}

export const polygonArea = (points) => length(polygonNormal(points)) / 2;

/** Any unit vector perpendicular to n. */
export function perpendicular(n) {
  const helper = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return normalize(cross(n, helper));
}

// 3x3 matrices are row-major arrays of 3 rows.
export const applyMatrix = (m, v) => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];

/** Rotation by `angle` radians about unit `axis` (Rodrigues). */
export function rotationAbout(axis, angle) {
  const [x, y, z] = normalize(axis);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

export function multiplyMatrices(a, b) {
  const out = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      out[r][c] = a[r][0] * b[0][c] + a[r][1] * b[1][c] + a[r][2] * b[2][c];
  return out;
}

/** The rotation that carries unit vector `from` onto unit vector `to`. */
export function rotationBetween(from, to) {
  const f = normalize(from);
  const t = normalize(to);
  const d = dot(f, t);
  if (d > 1 - 1e-12) return rotationAbout([0, 0, 1], 0);
  if (d < -1 + 1e-12) return rotationAbout(perpendicular(f), Math.PI);
  return rotationAbout(cross(f, t), Math.acos(d));
}

/**
 * Intersection point of three planes, each { normal, offset } with normal·x = offset.
 * Returns null when the planes do not meet in a single point.
 */
export function intersectThreePlanes(p1, p2, p3) {
  const n23 = cross(p2.normal, p3.normal);
  const det = dot(p1.normal, n23);
  if (Math.abs(det) < 1e-12) return null;
  const term1 = scale(n23, p1.offset);
  const term2 = scale(cross(p3.normal, p1.normal), p2.offset);
  const term3 = scale(cross(p1.normal, p2.normal), p3.offset);
  return scale(add(add(term1, term2), term3), 1 / det);
}
