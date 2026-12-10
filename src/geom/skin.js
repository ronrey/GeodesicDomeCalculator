// Skin panels: flat sheets of a given thickness laid on the outside of each face.
//
// Every panel edge is cut along a "joint plane" that contains the frame edge:
//   between two panels  — the plane bisecting the fold, so neighbours butt with no gap;
//   on a cut plane      — the cut plane itself, so the panel sits flat on the base or door sill;
//   on any other edge   — square to the panel.
// Each corner of the panel's inner and outer face is where that face's plane meets the two
// joint planes of the edges on either side. That one rule covers triangles, the clipped
// polygons at a plane cut, and any thickness.
import {
  sub, dot, cross, length, normalize, scale, add, angleBetween, intersectThreePlanes,
  polygonArea,
} from "./vec.js";

const DEG = 180 / Math.PI;

/**
 * @param {ReturnType<import("./analyze.js").analyzeDome>} analysis
 * @param {object} options
 * @param {number} options.thickness  panel thickness
 * @param {number} options.standoff   gap from the hub-centre plane to the panel's inner face
 * @param {{normal:number[], offset:number}[]} options.planes  cuts, offset in radii
 */
export function skinPanels(analysis, { thickness, standoff = 0, planes = [] }) {
  const { faces, struts, hubs, radius } = analysis;
  const position = (i) => hubs[i].position;

  const jointPlane = (face, edgeIndex) => {
    const a = face.hubs[edgeIndex];
    const b = face.hubs[(edgeIndex + 1) % face.hubs.length];
    const strut = struts[face.struts[edgeIndex]];
    const pa = position(a);
    const direction = normalize(sub(position(b), pa));
    const towardFace = sub(face.centre, pa);
    const orientAwayFromFace = (normal) => (dot(normal, towardFace) > 0 ? scale(normal, -1) : normal);

    let kind;
    let normal;
    if (strut.faces.length === 2) {
      const other = faces[strut.faces[0] === face.id ? strut.faces[1] : strut.faces[0]];
      normal = normalize(cross(direction, add(face.normal, other.normal)));
      kind = "mitre";
    } else {
      const shared = hubs[a].planes.find((p) => hubs[b].planes.includes(p));
      if (shared !== undefined) {
        normal = scale(planes[shared].normal, -1);
        kind = "cut";
      } else {
        normal = normalize(cross(direction, face.normal));
        kind = "square";
      }
    }
    normal = orientAwayFromFace(normal);
    // Positive bevel: the outer face reaches past the inner face along this edge.
    const bevel = Math.asin(Math.max(-1, Math.min(1, -dot(normal, face.normal)))) * DEG;
    return { normal, offset: dot(normal, pa), kind, bevel };
  };

  const panels = faces.map((face) => {
    const joints = face.hubs.map((_, i) => jointPlane(face, i));
    const base = dot(face.normal, face.points[0]);
    const corners = (offset) => {
      const plane = { normal: face.normal, offset };
      return face.hubs.map((_, i) => {
        const before = joints[(i + face.hubs.length - 1) % face.hubs.length];
        const after = joints[i];
        return intersectThreePlanes(plane, before, after) ?? add(face.points[i], scale(face.normal, offset - base));
      });
    };
    const inner = corners(base + standoff);
    const outer = corners(base + standoff + thickness);
    return {
      face: face.id,
      type: face.type,
      inner,
      outer,
      joints: joints.map(({ kind, bevel }) => ({ kind, bevel })),
      innerLengths: edgeLengths(inner),
      outerLengths: edgeLengths(outer),
      innerArea: polygonArea(inner),
      outerArea: polygonArea(outer),
    };
  });

  const types = analysis.faceTypes.map((type) => {
    const sample = panels[type.sampleFace];
    return {
      label: type.label,
      count: type.count,
      left: type.left,
      right: type.right,
      edgeTypes: type.edgeTypes,
      joints: sample.joints,
      innerLengths: sample.innerLengths,
      outerLengths: sample.outerLengths,
      outerAngles: cornerAngles(sample.outer),
      outerArea: sample.outerArea,
      innerArea: sample.innerArea,
      template: { outer: flatten(sample.outer), inner: flatten(sample.outer, sample.inner) },
    };
  });

  const outerArea = panels.reduce((s, p) => s + p.outerArea, 0);
  const innerArea = panels.reduce((s, p) => s + p.innerArea, 0);
  return {
    thickness,
    standoff,
    panels,
    types,
    totals: {
      outerArea,
      innerArea,
      // Prismatoid-style estimate of the material in all the panels.
      materialVolume: ((outerArea + innerArea) / 2) * thickness,
      outerRadius: Math.max(...panels.flatMap((p) => p.outer.map(length))),
      hubRadius: radius,
    },
  };
}

function edgeLengths(points) {
  return points.map((p, i) => length(sub(points[(i + 1) % points.length], p)));
}

function cornerAngles(points) {
  const n = points.length;
  return points.map((p, i) => angleBetween(sub(points[(i + n - 1) % n], p), sub(points[(i + 1) % n], p)) * DEG);
}

/**
 * Lays a planar polygon flat for a cutting template: first edge along +x, panel above it.
 * `reference` fixes the frame (so inner and outer outlines line up), defaulting to `points`.
 */
export function flatten(reference, points = reference) {
  const origin = reference[0];
  const u = normalize(sub(reference[1], origin));
  const normal = normalize(cross(sub(reference[1], origin), sub(reference[2], origin)));
  const v = cross(normal, u);
  return points.map((p) => {
    const d = sub(p, origin);
    return [dot(d, u), dot(d, v)];
  });
}
