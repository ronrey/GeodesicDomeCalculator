// Geodesic sphere construction: subdivide a base polyhedron, orient it, project to the sphere.
//
// Class I (alternate):  each base face is cut into ν² triangles by lines parallel to its edges.
// Class II (triacon):   the √3 refinement of Class I ν/2: every Class I triangle gains its centroid
//                       and each original edge flips to join neighbouring centroids. The struts then
//                       cross the base edges at right angles. ν must be even.
//
// Points are placed on the flat base face first and then pushed out to the sphere (the usual
// "Method 1" chord-factor geometry), so the numbers match published chord-factor tables.
import { basePolyhedron, symmetryAxis } from "./polyhedra.js";
import {
  add, scale, normalize, centroid, applyMatrix, rotationBetween,
  rotationAbout, multiplyMatrices,
} from "./vec.js";

const KEY_PRECISION = 1e9;
const pointKey = (p) => p.map((c) => Math.round(c * KEY_PRECISION)).join(",");

/**
 * @param {object} options
 * @param {"icosahedron"|"octahedron"|"tetrahedron"} options.base
 * @param {number} options.frequency  ν ≥ 1 (Class II requires an even ν)
 * @param {"I"|"II"} options.geodesicClass
 * @param {"vertex"|"edge"|"face"} options.axis  which feature of the base solid points up
 * @param {number} options.spinDegrees  rotation about the vertical axis
 * @param {number} options.tiltDegrees  tilt of the axis away from vertical (about the x axis)
 * @returns {{ vertices: number[][], faces: number[][], flat: number[][] }} unit-sphere mesh;
 *          `flat` holds each vertex's pre-projection position on its base face.
 */
export function buildGeodesicSphere({
  base = "icosahedron",
  frequency = 4,
  geodesicClass = "I",
  axis = "vertex",
  spinDegrees = 0,
  tiltDegrees = 0,
} = {}) {
  const nu = Math.round(frequency);
  if (!(nu >= 1)) throw new Error("Frequency must be a whole number of at least 1");
  if (geodesicClass === "II" && nu % 2 !== 0)
    throw new Error("Class II frequency must be even (2, 4, 6, …)");

  const solid = basePolyhedron(base);
  const orientation = multiplyMatrices(
    rotationAbout([1, 0, 0], (tiltDegrees * Math.PI) / 180),
    multiplyMatrices(
      rotationAbout([0, 0, 1], (spinDegrees * Math.PI) / 180),
      rotationBetween(symmetryAxis(solid, axis), [0, 0, 1]),
    ),
  );
  const oriented = {
    vertices: solid.vertices.map((v) => applyMatrix(orientation, v)),
    faces: solid.faces,
  };

  const classOneFrequency = geodesicClass === "II" ? nu / 2 : nu;
  const classOne = subdivideClassOne(oriented, classOneFrequency);
  return geodesicClass === "II" ? refineToClassTwo(classOne) : classOne;
}

function subdivideClassOne({ vertices, faces }, nu) {
  const mesh = { vertices: [], flat: [], faces: [] };
  const index = new Map();

  const addPoint = (flatPoint) => {
    const onSphere = normalize(flatPoint);
    const key = pointKey(onSphere);
    if (!index.has(key)) {
      index.set(key, mesh.vertices.length);
      mesh.vertices.push(onSphere);
      mesh.flat.push(flatPoint);
    }
    return index.get(key);
  };

  for (const [ia, ib, ic] of faces) {
    const [a, b, c] = [vertices[ia], vertices[ib], vertices[ic]];
    // Lattice point (i, j) sits at a + (i/ν)(b − a) + (j/ν)(c − a), i + j ≤ ν.
    const grid = [];
    for (let i = 0; i <= nu; i++) {
      grid.push([]);
      for (let j = 0; j <= nu - i; j++) {
        const k = nu - i - j;
        const flatPoint = add(add(scale(a, k / nu), scale(b, i / nu)), scale(c, j / nu));
        grid[i].push(addPoint(flatPoint));
      }
    }
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nu - i; j++) {
        mesh.faces.push([grid[i][j], grid[i + 1][j], grid[i][j + 1]]);
        if (j < nu - i - 1) mesh.faces.push([grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]);
      }
    }
  }
  return mesh;
}

function refineToClassTwo(classOne) {
  const vertices = [...classOne.vertices];
  const flat = [...classOne.flat];
  const centre = classOne.faces.map((face) => {
    const flatCentre = centroid(face.map((i) => classOne.flat[i]));
    vertices.push(normalize(flatCentre));
    flat.push(flatCentre);
    return vertices.length - 1;
  });

  // Every directed edge a→b belongs to exactly one face; its twin b→a to the neighbour.
  const faceOfDirectedEdge = new Map();
  classOne.faces.forEach((face, f) => {
    for (let s = 0; s < 3; s++) faceOfDirectedEdge.set(`${face[s]}>${face[(s + 1) % 3]}`, f);
  });

  const faces = [];
  classOne.faces.forEach((face, f) => {
    for (let s = 0; s < 3; s++) {
      const a = face[s];
      const b = face[(s + 1) % 3];
      const neighbour = faceOfDirectedEdge.get(`${b}>${a}`);
      if (neighbour === undefined) throw new Error("Class II refinement needs a closed mesh");
      // The flipped edge joins the two centroids; each side keeps one original corner.
      // Emitting the triangle at corner `a` from this face covers each corner exactly once.
      faces.push([a, centre[neighbour], centre[f]]);
    }
  });
  return { vertices, flat, faces };
}
