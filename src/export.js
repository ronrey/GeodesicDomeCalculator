// File exports: CSV tables, OBJ/STL meshes for CAD and printing, SVG panel templates, JSON.
import { formatLength, formatAngle } from "./format.js";
import { sub, cross, normalize } from "./geom/vec.js";

const csvCell = (value) => {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const toCsv = (rows) => rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
const n = (value, digits = 6) => (value === null || value === undefined ? "" : (+value).toFixed(digits));

export function strutsCsv(analysis, unit) {
  return toCsv([
    ["Type", `Length (${unit})`, `Cut length (${unit})`, "Quantity", "Chord factor", "End angle (deg)", "Dihedral (deg)", "On edge of dome"],
    ...analysis.strutTypes.map((t) => [
      t.label, n(t.length), n(t.cutLength), t.count, n(t.chordFactor), n(t.endAngle, 3), n(t.dihedral, 3), t.boundaryCount,
    ]),
  ]);
}

export function hubsCsv(analysis, unit) {
  return toCsv([
    ["Hub", "Type", "Valence", `x (${unit})`, `y (${unit})`, `z (${unit})`, "Struts in order", "Angles between struts (deg)"],
    ...analysis.hubs.map((h) => [
      h.index, h.type, h.valence, n(h.position[0]), n(h.position[1]), n(h.position[2]),
      h.spokes.map((s) => s.type).join(" "), h.spokes.map((s) => s.gapToNext.toFixed(2)).join(" "),
    ]),
  ]);
}

export function strutListCsv(analysis, unit) {
  return toCsv([
    ["Strut", "Type", "Hub A", "Hub B", `Length (${unit})`, "End angle A (deg)", "End angle B (deg)", "Dihedral (deg)"],
    ...analysis.struts.map((s) => [
      s.id, s.type, s.a, s.b, n(s.length), n(s.endAngles[0], 3), n(s.endAngles[1], 3), n(s.dihedral, 3),
    ]),
  ]);
}

export function panelsCsv(analysis, skin, unit) {
  return toCsv([
    ["Panel", "Sides", "Quantity", "Left", "Right", "Edge types", `Frame edges (${unit})`, "Corner angles (deg)",
      `Frame area (${unit}2)`, `Outer edges (${unit})`, `Inner edges (${unit})`, "Edge bevels (deg)", `Outer area (${unit}2)`],
    ...analysis.faceTypes.map((t, i) => {
      const s = skin.types[i];
      return [
        t.label, t.sides, t.count, t.left, t.right, t.edgeTypes.join(" "),
        t.edgeLengths.map((v) => n(v)).join(" "), t.angles.map((v) => n(v, 3)).join(" "), n(t.area),
        s.outerLengths.map((v) => n(v)).join(" "), s.innerLengths.map((v) => n(v)).join(" "),
        s.joints.map((j) => n(j.bevel, 3)).join(" "), n(s.outerArea),
      ];
    }),
  ]);
}

/** Wavefront OBJ of the frame surface (one polygon per panel), grouped by panel type. */
export function frameObj(analysis) {
  const lines = ["# Geodesic dome frame — hub centres and panel faces", "o dome"];
  for (const hub of analysis.hubs) lines.push(`v ${hub.position.map((c) => c.toFixed(6)).join(" ")}`);
  for (const type of analysis.faceTypes) {
    lines.push(`g ${type.label}`);
    for (const face of analysis.faces.filter((f) => f.type === type.label))
      lines.push(`f ${face.hubs.map((i) => i + 1).join(" ")}`);
  }
  lines.push("g struts");
  for (const strut of analysis.struts) lines.push(`l ${strut.a + 1} ${strut.b + 1}`);
  return lines.join("\n") + "\n";
}

/** Each skin panel as a closed solid: outer face, inner face and beveled edges. */
export function panelSolids(skin) {
  return skin.panels.map((panel) => {
    const k = panel.outer.length;
    const triangles = [];
    for (let i = 1; i < k - 1; i++) {
      triangles.push([panel.outer[0], panel.outer[i], panel.outer[i + 1]]);
      triangles.push([panel.inner[0], panel.inner[i + 1], panel.inner[i]]);
    }
    for (let i = 0; i < k; i++) {
      const j = (i + 1) % k;
      triangles.push([panel.inner[i], panel.inner[j], panel.outer[j]]);
      triangles.push([panel.inner[i], panel.outer[j], panel.outer[i]]);
    }
    return { type: panel.type, triangles };
  });
}

export function skinStl(skin) {
  const lines = ["solid dome_skin"];
  for (const solid of panelSolids(skin)) {
    for (const [a, b, c] of solid.triangles) {
      const normal = normalize(cross(sub(b, a), sub(c, a)));
      lines.push(`facet normal ${normal.map((x) => x.toExponential(6)).join(" ")}`, " outer loop");
      for (const p of [a, b, c]) lines.push(`  vertex ${p.map((x) => x.toExponential(6)).join(" ")}`);
      lines.push(" endloop", "endfacet");
    }
  }
  lines.push("endsolid dome_skin");
  return lines.join("\n") + "\n";
}

/**
 * Full-size cutting templates, one per panel type, laid out in rows.
 * Outer outline solid, inner outline dashed; edges carry their strut type, length and bevel.
 */
export function panelTemplatesSvg(skin, unit, lengthStyle) {
  const margin = 0.08;
  const { factor, svgUnit } = SVG_UNITS[unit];
  const items = skin.types.map((source) => {
    const scaled = (pts) => pts.map(([x, y]) => [x * factor, y * factor]);
    const type = { ...source, template: { outer: scaled(source.template.outer), inner: scaled(source.template.inner) } };
    const points = type.template.outer;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return { type, minX: Math.min(...xs), minY: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  });
  const largest = Math.max(...items.map((i) => Math.max(i.width, i.height)));
  const pad = largest * margin;
  const columns = Math.max(1, Math.ceil(Math.sqrt(items.length)));
  const cell = largest + pad * 2;
  const rows = Math.ceil(items.length / columns);
  const fontSize = largest * 0.035;
  const stroke = largest * 0.003;

  const shapes = items.map((item, index) => {
    const ox = (index % columns) * cell + pad - item.minX;
    // SVG y runs down; flip so templates read the same way round as the panel seen from outside.
    const oy = Math.floor(index / columns) * cell + pad + item.height + item.minY;
    const map = ([x, y]) => [x + ox, oy - y];
    const path = (pts) => pts.map(map).map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(4)},${y.toFixed(4)}`).join(" ") + " Z";
    const { type } = item;
    const outer = type.template.outer;
    const centre = outer.reduce((acc, p) => [acc[0] + p[0] / outer.length, acc[1] + p[1] / outer.length], [0, 0]);
    const edgeLabels = outer.map((p, i) => {
      const q = outer[(i + 1) % outer.length];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const toward = [centre[0] - mid[0], centre[1] - mid[1]];
      const len = Math.hypot(...toward) || 1;
      const at = map([mid[0] + (toward[0] / len) * fontSize * 1.6, mid[1] + (toward[1] / len) * fontSize * 1.6]);
      const angle = (Math.atan2(-(q[1] - p[1]), q[0] - p[0]) * 180) / Math.PI;
      const upright = angle > 90 || angle < -90 ? angle + 180 : angle;
      const text = `${type.edgeTypes[i]} · ${formatLength(type.outerLengths[i], unit, { style: lengthStyle })} · ${formatAngle(type.joints[i].bevel, 1)}`;
      return `<text x="${at[0].toFixed(4)}" y="${at[1].toFixed(4)}" font-size="${(fontSize * 0.8).toFixed(4)}" text-anchor="middle" dominant-baseline="middle" transform="rotate(${upright.toFixed(2)} ${at[0].toFixed(4)} ${at[1].toFixed(4)})">${text}</text>`;
    }).join("\n");
    const [cx, cy] = map(centre);
    return `<g>
<path d="${path(outer)}" fill="none" stroke="#000" stroke-width="${stroke}"/>
<path d="${path(type.template.inner)}" fill="none" stroke="#666" stroke-width="${stroke}" stroke-dasharray="${stroke * 6} ${stroke * 4}"/>
<text x="${cx.toFixed(4)}" y="${cy.toFixed(4)}" font-size="${(fontSize * 1.6).toFixed(4)}" font-weight="bold" text-anchor="middle" dominant-baseline="middle">${type.label} × ${type.count}</text>
${edgeLabels}
</g>`;
  });

  const width = columns * cell;
  const height = rows * cell;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width.toFixed(3)}${svgUnit}" height="${height.toFixed(3)}${svgUnit}" viewBox="0 0 ${width} ${height}" font-family="Helvetica, Arial, sans-serif">
<title>Geodesic dome panel templates — full size, outer face solid, inner face dashed, edges: strut · outer length · bevel</title>
${shapes.join("\n")}
</svg>
`;
}

// SVG understands in, cm and mm, so templates open in a drawing program at true size.
const SVG_UNITS = {
  ft: { factor: 12, svgUnit: "in" },
  in: { factor: 1, svgUnit: "in" },
  m: { factor: 1000, svgUnit: "mm" },
  cm: { factor: 1, svgUnit: "cm" },
  mm: { factor: 1, svgUnit: "mm" },
};

export function geometryJson(state, analysis, skin) {
  return JSON.stringify({
    generator: "Geodesic Dome Calculator v2",
    settings: state,
    hubs: analysis.hubs.map((h) => ({ id: h.index, type: h.type, position: h.position, struts: h.struts })),
    struts: analysis.struts.map((s) => ({ id: s.id, type: s.type, hubs: [s.a, s.b], length: s.length, dihedral: s.dihedral })),
    panels: analysis.faces.map((f) => ({ id: f.id, type: f.type, hubs: f.hubs, area: f.area })),
    skin: skin.panels.map((p) => ({ panel: p.face, outer: p.outer, inner: p.inner, bevels: p.joints.map((j) => j.bevel) })),
    totals: analysis.totals,
  }, null, 1);
}

export function download(filename, content, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
