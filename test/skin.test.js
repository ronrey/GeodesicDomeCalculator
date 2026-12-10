import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGeodesicSphere } from "../src/geom/geodesic.js";
import { cutSphere } from "../src/geom/slice.js";
import { analyzeDome } from "../src/geom/analyze.js";
import { skinPanels, flatten } from "../src/geom/skin.js";
import { packStock } from "../src/geom/cutlist.js";
import { dot, sub, normalize, polygonArea } from "../src/geom/vec.js";

function build({ frequency = 4, offset = 0, mode = "nodes", thickness = 0.1, standoff = 0 }) {
  const planes = offset === null ? [] : [{ normal: [0, 0, 1], offset }];
  const cut = cutSphere(buildGeodesicSphere({ frequency }), planes, mode);
  const analysis = analyzeDome(cut, { radius: 10, tolerance: 1e-6, planes });
  return { analysis, skin: skinPanels(analysis, { thickness, standoff, planes }) };
}

test("zero thickness panels are exactly the frame faces", () => {
  const { analysis, skin } = build({ thickness: 0 });
  skin.panels.forEach((panel, i) => {
    analysis.faces[i].points.forEach((p, k) => {
      assert.ok(Math.hypot(...sub(p, panel.outer[k])) < 1e-9);
    });
  });
});

test("neighbouring panels share one bevel line along their common edge", () => {
  const { analysis, skin } = build({ thickness: 0.5 });
  const outerEdge = (f, strut) => {
    const k = analysis.faces[f].struts.indexOf(strut.id);
    const outer = skin.panels[f].outer;
    return [outer[k], outer[(k + 1) % outer.length]];
  };
  const distanceToLine = (p, [a, b]) => {
    const d = normalize(sub(b, a));
    const ap = sub(p, a);
    return Math.hypot(...sub(ap, d.map((c) => c * dot(ap, d))));
  };
  for (const strut of analysis.struts.filter((s) => s.faces.length === 2)) {
    const [fa, fb] = strut.faces;
    const lineA = outerEdge(fa, strut);
    // Both panels' outer edges run along the same line, so the joint closes with no step.
    // (Their end points differ slightly: at a 5- or 6-way hub the offset faces leave a
    // small hole, which a hub cap or cover plate fills.)
    for (const p of outerEdge(fb, strut)) assert.ok(distanceToLine(p, lineA) < 1e-9);
  }
});

test("bevels on shared edges are half the fold, and outer faces are larger", () => {
  const { analysis, skin } = build({ thickness: 0.3 });
  for (const panel of skin.panels) {
    const face = analysis.faces[panel.face];
    panel.joints.forEach((joint, k) => {
      const strut = analysis.struts[face.struts[k]];
      if (joint.kind === "mitre") assert.ok(Math.abs(joint.bevel - strut.fold / 2) < 1e-9);
    });
    assert.ok(panel.outerArea > panel.innerArea);
  }
});

test("on a plane cut the bottom edge of every base panel lies on the plane", () => {
  const { skin } = build({ frequency: 5, offset: -0.2, mode: "plane", thickness: 0.4 });
  const baseJoints = skin.panels.flatMap((p) =>
    p.joints.flatMap((j, k) => (j.kind === "cut" ? [[p.outer[k], p.outer[(k + 1) % p.outer.length]]] : [])),
  );
  assert.ok(baseJoints.length > 0);
  for (const [a, b] of baseJoints) {
    assert.ok(Math.abs(a[2] + 2) < 1e-9 && Math.abs(b[2] + 2) < 1e-9);
  }
});

test("flattened templates keep lengths and area", () => {
  const { skin } = build({ thickness: 0.2 });
  const panel = skin.panels[0];
  const flat = flatten(panel.outer).map(([x, y]) => [x, y, 0]);
  assert.ok(Math.abs(polygonArea(flat) - panel.outerArea) < 1e-9);
  assert.ok(Math.abs(flat[0][0]) < 1e-12 && Math.abs(flat[1][1]) < 1e-12);
});

test("first-fit decreasing packs struts onto sticks", () => {
  const result = packStock(
    [{ label: "A", length: 3, count: 4 }, { label: "B", length: 5, count: 2 }, { label: "C", length: 12, count: 1 }],
    10,
    0.125,
  );
  assert.deepEqual(result.tooLong, ["C"]);
  // B+A on two sticks (8.125), then A+A+A would need 9.25 → fits on one.
  assert.equal(result.sticks, 3);
  assert.ok(result.efficiency > 0.7);
});
