// Base polyhedra for geodesic subdivision, as unit-sphere vertices and outward faces.
import { normalize, cross, sub, dot, centroid } from "./vec.js";

const PHI = (1 + Math.sqrt(5)) / 2;

const RAW = {
  icosahedron: {
    vertices: [
      [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
      [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
      [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
    ],
    faces: [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ],
  },
  octahedron: {
    vertices: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
    faces: [
      [4, 0, 2], [4, 2, 1], [4, 1, 3], [4, 3, 0],
      [5, 2, 0], [5, 1, 2], [5, 3, 1], [5, 0, 3],
    ],
  },
  tetrahedron: {
    vertices: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]],
    faces: [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]],
  },
};

export const POLYHEDRA = Object.keys(RAW);

/** Returns { vertices, faces } on the unit sphere with every face wound counter-clockwise from outside. */
export function basePolyhedron(name) {
  const raw = RAW[name];
  if (!raw) throw new Error(`Unknown base polyhedron "${name}"`);
  const vertices = raw.vertices.map(normalize);
  const faces = raw.faces.map((face) => {
    const [a, b, c] = face.map((i) => vertices[i]);
    const outward = dot(cross(sub(b, a), sub(c, a)), centroid([a, b, c])) > 0;
    return outward ? [...face] : [face[0], face[2], face[1]];
  });
  return { vertices, faces };
}

/**
 * The symmetry axis that should point straight up for a given choice:
 * "vertex" (5-fold on the icosahedron), "edge" (2-fold) or "face" (3-fold).
 */
export function symmetryAxis({ vertices, faces }, kind) {
  const firstFace = faces.find((f) => f.includes(0));
  if (kind === "vertex") return vertices[0];
  if (kind === "face") return normalize(centroid(firstFace.map((i) => vertices[i])));
  if (kind === "edge") {
    const neighbour = firstFace.find((i) => i !== 0);
    return normalize(centroid([vertices[0], vertices[neighbour]]));
  }
  throw new Error(`Unknown axis kind "${kind}"`);
}
