// Cutting a geodesic sphere with planes: great circles (through the centre) and
// lesser circles (offset from it). A plane is { normal, offset }: the kept side is
// normal·p ≥ offset, with offset measured in sphere radii (−1 … 1).
//
//   "nodes" mode keeps whole triangles whose corners all lie on the kept side, so
//           the edge of the dome follows existing struts (the classic 5/8, 3/8 cuts).
//   "plane" mode clips triangles exactly at the plane. Struts that cross it are
//           shortened and new hubs appear on the cut circle, giving a flat base at any height.
import { dot, lerp, normalize, polygonArea } from "./vec.js";

const ON_PLANE = 1e-9;

/** Plane from an azimuth/elevation of its normal (degrees) and an offset in radii. */
export function planeFromAngles({ azimuthDeg = 0, elevationDeg = 90, offset = 0 }) {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return {
    normal: normalize([Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]),
    offset,
  };
}

/** Distinct heights (in radii) of the sphere's hubs along a direction: the rows you can cut on. */
export function nodeRows(vertices, normal, tolerance = 1e-7) {
  const heights = vertices.map((v) => dot(v, normal)).sort((a, b) => b - a);
  const rows = [];
  for (const h of heights) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.height - h) <= tolerance) last.count += 1;
    else rows.push({ height: h, count: 1 });
  }
  return rows;
}

/**
 * @param {{vertices:number[][], faces:number[][]}} sphere unit-sphere mesh
 * @param {{normal:number[], offset:number}[]} planes
 * @param {"nodes"|"plane"} mode
 * @returns {{vertices:number[][], faces:number[][], onSphere:boolean[], planeOf:number[][]}}
 *   planeOf[v] lists the indices of the planes hub v lies on.
 */
export function cutSphere(sphere, planes, mode = "plane") {
  let mesh = {
    vertices: sphere.vertices,
    faces: sphere.faces,
    onSphere: sphere.vertices.map(() => true),
  };
  planes.forEach((plane) => {
    mesh = mode === "nodes" ? keepWholeFaces(mesh, plane) : clipFaces(mesh, plane);
  });
  mesh = compact(mesh);
  const planeOf = mesh.vertices.map((v) =>
    planes.flatMap((p, i) => (Math.abs(dot(v, p.normal) - p.offset) <= 1e-7 ? [i] : [])),
  );
  return { ...mesh, planeOf };
}

function keepWholeFaces(mesh, { normal, offset }) {
  const keep = (i) => dot(mesh.vertices[i], normal) - offset >= -1e-7;
  return { ...mesh, faces: mesh.faces.filter((face) => face.every(keep)) };
}

function clipFaces(mesh, { normal, offset }) {
  const vertices = [...mesh.vertices];
  const onSphere = [...mesh.onSphere];
  const distance = vertices.map((v) => dot(v, normal) - offset);
  const crossings = new Map();

  const crossing = (a, b) => {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (!crossings.has(key)) {
      const t = distance[a] / (distance[a] - distance[b]);
      vertices.push(lerp(vertices[a], vertices[b], t));
      onSphere.push(false);
      distance.push(0);
      crossings.set(key, vertices.length - 1);
    }
    return crossings.get(key);
  };

  const inside = (i) => distance[i] >= -ON_PLANE;
  const faces = [];
  for (const face of mesh.faces) {
    if (face.every(inside)) { faces.push(face); continue; }
    if (!face.some((i) => distance[i] > ON_PLANE)) continue;
    const clipped = [];
    face.forEach((current, s) => {
      const next = face[(s + 1) % face.length];
      if (inside(current)) clipped.push(current);
      const strictlyIn = (i) => distance[i] > ON_PLANE;
      const strictlyOut = (i) => distance[i] < -ON_PLANE;
      if ((strictlyIn(current) && strictlyOut(next)) || (strictlyOut(current) && strictlyIn(next)))
        clipped.push(crossing(current, next));
    });
    if (clipped.length >= 3 && polygonArea(clipped.map((i) => vertices[i])) > 1e-12)
      faces.push(clipped);
  }
  return { vertices, faces, onSphere };
}

function compact({ vertices, faces, onSphere }) {
  const remap = new Map();
  const out = { vertices: [], faces: [], onSphere: [] };
  for (const face of faces) {
    out.faces.push(face.map((i) => {
      if (!remap.has(i)) {
        remap.set(i, out.vertices.length);
        out.vertices.push(vertices[i]);
        out.onSphere.push(onSphere[i]);
      }
      return remap.get(i);
    }));
  }
  return out;
}
