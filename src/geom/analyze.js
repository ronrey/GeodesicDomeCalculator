// Turns a cut geodesic mesh into a buildable dome: struts, hubs and panels with their
// types, angles and quantities, plus the dome's overall measures.
import {
  sub, add, scale, dot, cross, length, normalize, centroid, angleBetween,
  polygonNormal, polygonArea, perpendicular,
} from "./vec.js";

const DEG = 180 / Math.PI;

/** A, B, … Z, AA, AB, … */
export function typeLabel(index) {
  let label = "";
  let n = index + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    label = String.fromCharCode(65 + r) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/** Groups sorted values into runs where neighbours differ by at most `tolerance`. */
export function clusterValues(values, tolerance) {
  const order = values.map((v, i) => i).sort((a, b) => values[a] - values[b]);
  const groupOf = new Array(values.length);
  const groups = [];
  let previous = -Infinity;
  for (const i of order) {
    if (values[i] - previous > tolerance) groups.push({ members: [] });
    const group = groups[groups.length - 1];
    group.members.push(i);
    groupOf[i] = groups.length - 1;
    previous = values[i];
  }
  return { groups, groupOf };
}

/**
 * Canonical key for a cyclic sequence, the same for every rotation and mirror image.
 * handedness says which way round this instance reads: "either" when it is its own mirror.
 */
function canonicalCycle(items) {
  const smallestRotation = (sequence) => {
    let best = null;
    for (let r = 0; r < sequence.length; r++) {
      const key = [...sequence.slice(r), ...sequence.slice(0, r)].join("|");
      if (best === null || key < best) best = key;
    }
    return best;
  };
  const forward = smallestRotation(items);
  const backward = smallestRotation([...items].reverse());
  if (forward === backward) return { key: forward, handedness: "either" };
  return forward < backward
    ? { key: forward, handedness: "right" }
    : { key: backward, handedness: "left" };
}

/**
 * @param {ReturnType<import("./slice.js").cutSphere>} cut  unit-sphere mesh after cutting
 * @param {object} options
 * @param {number} options.radius      hub-centre radius, in display units
 * @param {number} options.tolerance   lengths closer than this share a strut type
 * @param {number} options.hubOffset   length removed from each strut end by the hub
 * @param {{normal:number[], offset:number}[]} options.planes  the cuts (offset in radii)
 */
export function analyzeDome(cut, { radius, tolerance, hubOffset = 0, planes = [] }) {
  const tol = Math.max(tolerance, 1e-12);
  const positions = cut.vertices.map((v) => scale(v, radius));

  // ---- Struts: one per mesh edge ------------------------------------------------------
  const struts = [];
  const strutIndex = new Map();
  const directedFace = new Map();
  const faces = cut.faces.map((loop, id) => {
    const points = loop.map((i) => positions[i]);
    const normal = normalize(polygonNormal(points));
    const edges = loop.map((a, s) => {
      const b = loop[(s + 1) % loop.length];
      directedFace.set(`${a}>${b}`, id);
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (!strutIndex.has(key)) {
        strutIndex.set(key, struts.length);
        struts.push({ id: struts.length, a: Math.min(a, b), b: Math.max(a, b), faces: [] });
      }
      const strut = struts[strutIndex.get(key)];
      strut.faces.push(id);
      return strut.id;
    });
    return { id, hubs: loop, struts: edges, points, normal, centre: centroid(points) };
  });

  const hubNormal = positions.map((p) => normalize(p));
  for (const strut of struts) {
    const pa = positions[strut.a];
    const pb = positions[strut.b];
    strut.length = length(sub(pb, pa));
    strut.cutLength = Math.max(0, strut.length - 2 * hubOffset);
    const direction = normalize(sub(pb, pa));
    // How far the strut dips below each hub's tangent plane (the hub's "axial" angle).
    strut.endAngles = [
      Math.asin(Math.max(-1, Math.min(1, -dot(direction, hubNormal[strut.a])))) * DEG,
      Math.asin(Math.max(-1, Math.min(1, dot(direction, hubNormal[strut.b])))) * DEG,
    ];
    strut.centralAngle = angleBetween(pa, pb) * DEG;
    strut.boundary = strut.faces.length === 1;
    if (strut.faces.length === 2) {
      const [f1, f2] = strut.faces.map((f) => faces[f].normal);
      strut.fold = angleBetween(f1, f2) * DEG;     // how sharply the surface turns here
      strut.dihedral = 180 - strut.fold;            // interior angle between the panels
    } else {
      strut.fold = null;
      strut.dihedral = null;
    }
  }

  const strutClusters = clusterValues(struts.map((s) => s.length), tol);
  const strutTypes = strutClusters.groups.map((group, index) => {
    const members = group.members.map((i) => struts[i]);
    const mean = (pick) => {
      const values = members.map(pick).filter((v) => v !== null);
      return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
    };
    return {
      label: typeLabel(index),
      count: members.length,
      length: mean((s) => s.length),
      cutLength: mean((s) => s.cutLength),
      chordFactor: mean((s) => s.length) / radius,
      endAngle: mean((s) => (s.endAngles[0] + s.endAngles[1]) / 2),
      dihedral: mean((s) => s.dihedral),
      boundaryCount: members.filter((s) => s.boundary).length,
      spread: Math.max(...members.map((s) => s.length)) - Math.min(...members.map((s) => s.length)),
    };
  });
  struts.forEach((s, i) => { s.type = strutTypes[strutClusters.groupOf[i]].label; });

  // ---- Panels --------------------------------------------------------------------------
  for (const face of faces) {
    const n = face.points.length;
    face.area = polygonArea(face.points);
    face.edgeLengths = face.struts.map((s) => struts[s].length);
    face.angles = face.points.map((p, i) => {
      const prev = face.points[(i + n - 1) % n];
      const next = face.points[(i + 1) % n];
      return angleBetween(sub(prev, p), sub(next, p)) * DEG;
    });
    const edgeTypes = face.struts.map((s) => struts[s].type);
    const shape = n > 3 ? face.angles.map((a) => a.toFixed(1)) : [];
    const cycle = canonicalCycle(edgeTypes.map((t, i) => (shape.length ? `${t}@${shape[i]}` : t)));
    face.signature = `${n}:${cycle.key}`;
    face.handedness = cycle.handedness;
    face.edgeTypes = edgeTypes;
  }
  const faceTypeOrder = [...new Set(faces.map((f) => f.signature))].sort((a, b) => {
    const fa = faces.find((f) => f.signature === a);
    const fb = faces.find((f) => f.signature === b);
    return fa.points.length - fb.points.length || fa.area - fb.area;
  });
  const faceTypes = faceTypeOrder.map((signature, index) => {
    const members = faces.filter((f) => f.signature === signature);
    const sample = members[0];
    return {
      label: `P${index + 1}`,
      signature,
      sides: sample.points.length,
      count: members.length,
      left: members.filter((f) => f.handedness === "left").length,
      right: members.filter((f) => f.handedness === "right").length,
      edgeTypes: sample.edgeTypes,
      edgeLengths: sample.edgeLengths,
      angles: sample.angles,
      area: sample.area,
      sampleFace: sample.id,
    };
  });
  const faceTypeBySignature = new Map(faceTypes.map((t) => [t.signature, t.label]));
  faces.forEach((f) => { f.type = faceTypeBySignature.get(f.signature); });

  // ---- Hubs ----------------------------------------------------------------------------
  const hubs = positions.map((position, index) => ({
    index,
    position,
    normal: hubNormal[index],
    struts: [],
    onSphere: cut.onSphere[index],
    planes: cut.planeOf[index],
  }));
  struts.forEach((s) => { hubs[s.a].struts.push(s.id); hubs[s.b].struts.push(s.id); });
  for (const hub of hubs) {
    const u = perpendicular(hub.normal);
    const v = cross(hub.normal, u);
    const spokes = hub.struts.map((id) => {
      const strut = struts[id];
      const other = strut.a === hub.index ? strut.b : strut.a;
      const d = sub(positions[other], hub.position);
      return { strut: id, type: strut.type, azimuth: Math.atan2(dot(d, v), dot(d, u)) };
    }).sort((p, q) => p.azimuth - q.azimuth);
    hub.spokes = spokes.map((spoke, i) => {
      const next = spokes[(i + 1) % spokes.length];
      let gap = (next.azimuth - spoke.azimuth) * DEG;
      if (gap <= 0) gap += 360;
      return { ...spoke, gapToNext: spokes.length > 1 ? gap : 360 };
    });
    hub.valence = spokes.length;
    hub.onEdge = hub.struts.some((id) => struts[id].boundary);
    const cycle = canonicalCycle(spokes.map((s) => s.type));
    hub.signature = `${hub.valence}:${hub.onSphere ? "s" : "c"}:${cycle.key}`;
  }
  const hubTypeOrder = [...new Set(hubs.map((h) => h.signature))].sort((a, b) => {
    const ha = hubs.find((h) => h.signature === a);
    const hb = hubs.find((h) => h.signature === b);
    return hb.valence - ha.valence || a.localeCompare(b);
  });
  const hubTypes = hubTypeOrder.map((signature, index) => {
    const members = hubs.filter((h) => h.signature === signature);
    return {
      label: `H${index + 1}`,
      signature,
      valence: members[0].valence,
      count: members.length,
      spokes: members[0].spokes.map((s) => s.type),
      onCut: !members[0].onSphere,
      onEdge: members[0].onEdge,
      sampleHub: members[0].index,
    };
  });
  const hubTypeBySignature = new Map(hubTypes.map((t) => [t.signature, t.label]));
  hubs.forEach((h) => { h.type = hubTypeBySignature.get(h.signature); });

  // ---- Openings (boundary loops) and the closed volume ---------------------------------
  const nextOnBoundary = new Map();
  for (const key of directedFace.keys()) {
    const [a, b] = key.split(">").map(Number);
    if (!directedFace.has(`${b}>${a}`)) nextOnBoundary.set(a, b);
  }
  const openings = [];
  const visited = new Set();
  for (const start of nextOnBoundary.keys()) {
    if (visited.has(start)) continue;
    const loop = [];
    let current = start;
    while (current !== undefined && !visited.has(current)) {
      visited.add(current);
      loop.push(current);
      current = nextOnBoundary.get(current);
    }
    if (loop.length >= 3) openings.push(loop);
  }

  const axis = planes[0]?.normal ?? [0, 0, 1];
  const openingDetails = openings.map((loop) => {
    const points = loop.map((i) => positions[i]);
    const perimeter = points.reduce((s, p, i) => s + length(sub(points[(i + 1) % points.length], p)), 0);
    // Boundary loops run clockwise seen from outside, so the closing cap reverses them.
    const capNormal = polygonNormal([...points].reverse());
    const projectedArea = Math.abs(dot(capNormal, axis)) / 2;
    return { hubs: loop, perimeter, area: length(capNormal) / 2, projectedArea, centre: centroid(points) };
  });

  let volume = 0;
  const tetra = (a, b, c) => dot(a, cross(b, c)) / 6;
  for (const face of faces) {
    for (let i = 1; i < face.points.length - 1; i++)
      volume += tetra(face.points[0], face.points[i], face.points[i + 1]);
  }
  for (const opening of openingDetails) {
    const points = opening.hubs.map((i) => positions[i]);
    for (let i = 0; i < points.length; i++)
      volume += tetra(opening.centre, points[(i + 1) % points.length], points[i]);
  }

  const heights = positions.map((p) => dot(p, axis));
  const floor = openingDetails.reduce((best, o) => (!best || o.projectedArea > best.projectedArea ? o : best), null);
  const surfaceArea = faces.reduce((s, f) => s + f.area, 0);
  const baseOffset = planes[0] ? planes[0].offset * radius : -radius;
  const capHeight = radius - baseOffset;

  const totals = {
    hubs: hubs.length,
    struts: struts.length,
    panels: faces.length,
    strutTypes: strutTypes.length,
    hubTypes: hubTypes.length,
    panelTypes: faceTypes.length,
    totalStrutLength: struts.reduce((s, x) => s + x.length, 0),
    totalCutLength: struts.reduce((s, x) => s + x.cutLength, 0),
    surfaceArea,
    volume: Math.abs(volume),
    height: Math.max(...heights) - Math.min(...heights),
    floorArea: floor ? floor.projectedArea : 0,
    floorPerimeter: floor ? floor.perimeter : 0,
    floorDiameter: floor ? Math.sqrt((4 * floor.projectedArea) / Math.PI) : 0,
    // How far the base hubs sit from one level: 0 for a plane cut, small for some node-row cuts.
    // Hubs on a trim plane (a door through the base ring) are not part of the floor ring.
    baseUnevenness: (() => {
      const ring = floor ? floor.hubs.filter((i) => !cut.planeOf[i].some((p) => p > 0)) : [];
      if (ring.length < 2) return 0;
      const h = ring.map((i) => heights[i]);
      return Math.max(...h) - Math.min(...h);
    })(),
    eulerCharacteristic: hubs.length - struts.length + faces.length,
    // The smooth spherical cap the dome approximates (base plane only).
    sphere: {
      radius,
      capHeight,
      capArea: 2 * Math.PI * radius * capHeight,
      capVolume: (Math.PI * capHeight * capHeight * (3 * radius - capHeight)) / 3,
      fraction: capHeight / (2 * radius),
    },
  };

  return { radius, struts, strutTypes, faces, faceTypes, hubs, hubTypes, openings: openingDetails, totals };
}
