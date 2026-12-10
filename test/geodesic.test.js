import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGeodesicSphere } from "../src/geom/geodesic.js";
import { cutSphere, nodeRows } from "../src/geom/slice.js";
import { analyzeDome, typeLabel, clusterValues } from "../src/geom/analyze.js";

const UP = [0, 0, 1];

function dome({ frequency, geodesicClass = "I", base, axis, offset, mode = "nodes", radius = 1 }) {
  const sphere = buildGeodesicSphere({ frequency, geodesicClass, base, axis });
  const planes = offset === undefined ? [] : [{ normal: UP, offset }];
  const cut = cutSphere(sphere, planes, mode);
  return { sphere, analysis: analyzeDome(cut, { radius, tolerance: 1e-6, planes }) };
}

const chordFactors = (analysis) => analysis.strutTypes.map((t) => +t.chordFactor.toFixed(5));
const counts = (analysis) => analysis.strutTypes.map((t) => t.count);

test("Class I icosahedral spheres follow V = 10ν²+2, E = 30ν², F = 20ν²", () => {
  for (const nu of [1, 2, 3, 4, 5, 6, 8]) {
    const { analysis } = dome({ frequency: nu });
    assert.equal(analysis.totals.hubs, 10 * nu * nu + 2, `hubs at ${nu}V`);
    assert.equal(analysis.totals.struts, 30 * nu * nu, `struts at ${nu}V`);
    assert.equal(analysis.totals.panels, 20 * nu * nu, `panels at ${nu}V`);
    assert.equal(analysis.totals.eulerCharacteristic, 2);
  }
});

test("Class II spheres have T = 3(ν/2)² and stay closed", () => {
  for (const nu of [2, 4, 6]) {
    const t = 3 * (nu / 2) ** 2;
    const { analysis } = dome({ frequency: nu, geodesicClass: "II" });
    assert.equal(analysis.totals.hubs, 10 * t + 2);
    assert.equal(analysis.totals.struts, 30 * t);
    assert.equal(analysis.totals.panels, 20 * t);
  }
  assert.throws(() => buildGeodesicSphere({ frequency: 3, geodesicClass: "II" }), /even/);
});

test("2V chord factors match the published table", () => {
  const { analysis } = dome({ frequency: 2 });
  assert.deepEqual(chordFactors(analysis), [0.54653, 0.61803]);
});

test("3V 5/8 dome: three struts, 30 / 55 / 80 of them", () => {
  const sphere = buildGeodesicSphere({ frequency: 3 });
  // The 5/8 base is two node rows 0.016 R apart; cut just below the lower one.
  const rows = nodeRows(sphere.vertices, UP);
  const fiveEighths = rows.find((r) => Math.abs((1 - r.height) / 2 - 0.5938) < 1e-3);
  const { analysis } = dome({ frequency: 3, offset: fiveEighths.height });
  assert.deepEqual(chordFactors(analysis), [0.34862, 0.40355, 0.41241]);
  assert.deepEqual(counts(analysis), [30, 55, 80]);
  assert.ok(analysis.totals.baseUnevenness > 0.015 && analysis.totals.baseUnevenness < 0.017);
});

test("4V hemisphere: six struts and 250 in all", () => {
  const { analysis } = dome({ frequency: 4, offset: 0 });
  assert.deepEqual(chordFactors(analysis), [0.25318, 0.29453, 0.29524, 0.29859, 0.31287, 0.32492]);
  assert.deepEqual(counts(analysis), [30, 60, 30, 30, 70, 30]);
  assert.equal(analysis.totals.struts, 250);
  assert.equal(analysis.totals.hubs, 91);
  assert.ok(analysis.totals.baseUnevenness < 1e-12);
});

test("a vertex-up hemisphere has a 5-way hub at its crown", () => {
  const { analysis } = dome({ frequency: 4, offset: 0 });
  const crown = analysis.hubs.reduce((top, h) => (h.position[2] > top.position[2] ? h : top));
  assert.equal(crown.valence, 5);
  assert.ok(Math.abs(crown.position[2] - 1) < 1e-12);
});

test("mirror-image panels are counted by hand", () => {
  const { analysis } = dome({ frequency: 4, offset: 0 });
  const chiral = analysis.faceTypes.find((t) => t.left > 0);
  assert.ok(chiral, "4V has a chiral panel");
  assert.equal(chiral.left, chiral.right);
});

test("plane cuts give a flat base on any lesser circle", () => {
  for (const offset of [-0.3, -0.1, 0.17, 0.4]) {
    const { analysis } = dome({ frequency: 5, offset, mode: "plane", radius: 10 });
    const base = analysis.hubs.filter((h) => h.planes.includes(0));
    assert.ok(base.length >= 3);
    for (const hub of base) assert.ok(Math.abs(hub.position[2] - offset * 10) < 1e-9);
    assert.equal(analysis.totals.baseUnevenness < 1e-9, true);
    assert.equal(analysis.totals.eulerCharacteristic, 1, "a dome is a disc");
  }
});

test("volume and area converge on the spherical cap", () => {
  for (const offset of [0, -0.25, 0.3]) {
    const { analysis } = dome({ frequency: 12, offset, mode: "plane", radius: 2 });
    const { sphere } = analysis.totals;
    assert.ok(analysis.totals.volume < sphere.capVolume);
    assert.ok(analysis.totals.volume / sphere.capVolume > 0.985, `volume at ${offset}`);
    assert.ok(analysis.totals.surfaceArea / sphere.capArea > 0.985, `area at ${offset}`);
  }
  const full = dome({ frequency: 12, radius: 1 }).analysis.totals;
  assert.ok(Math.abs(full.volume - (4 / 3) * Math.PI) / ((4 / 3) * Math.PI) < 0.015);
  assert.equal(full.floorArea, 0);
});

test("a great-circle hemisphere's floor is close to πR²", () => {
  const { analysis } = dome({ frequency: 8, offset: 0, radius: 3 });
  assert.ok(Math.abs(analysis.totals.floorArea / (Math.PI * 9) - 1) < 0.02);
});

test("tilted great circles cut through the sphere's centre", () => {
  const sphere = buildGeodesicSphere({ frequency: 4 });
  const normal = [Math.SQRT1_2, 0, Math.SQRT1_2];
  const cut = cutSphere(sphere, [{ normal, offset: 0 }], "plane");
  const analysis = analyzeDome(cut, { radius: 1, tolerance: 1e-6, planes: [{ normal, offset: 0 }] });
  assert.ok(Math.abs(analysis.totals.volume / ((2 / 3) * Math.PI) - 1) < 0.05);
});

test("several planes cut a door or a wall", () => {
  const sphere = buildGeodesicSphere({ frequency: 6 });
  const planes = [{ normal: UP, offset: 0 }, { normal: [-1, 0, 0], offset: -0.8 }];
  const cut = cutSphere(sphere, planes, "plane");
  const analysis = analyzeDome(cut, { radius: 1, tolerance: 1e-6, planes });
  assert.ok(analysis.hubs.some((h) => h.planes.includes(1)));
  assert.ok(analysis.hubs.every((h) => h.position[0] <= 0.8 + 1e-9));
  assert.equal(analysis.totals.eulerCharacteristic, 1);
});

test("hub offset shortens every strut by two hub offsets", () => {
  const sphere = buildGeodesicSphere({ frequency: 3 });
  const cut = cutSphere(sphere, [], "nodes");
  const analysis = analyzeDome(cut, { radius: 10, tolerance: 1e-6, hubOffset: 0.25 });
  for (const s of analysis.struts) assert.ok(Math.abs(s.length - s.cutLength - 0.5) < 1e-12);
});

test("labels run A…Z then AA, AB", () => {
  assert.equal(typeLabel(0), "A");
  assert.equal(typeLabel(25), "Z");
  assert.equal(typeLabel(26), "AA");
  assert.equal(typeLabel(27), "AB");
  assert.equal(typeLabel(701), "ZZ");
  assert.equal(typeLabel(702), "AAA");
});

test("clustering splits on gaps, not on drift from the first member", () => {
  const { groups } = clusterValues([1.0, 1.0004, 1.0008, 1.0012, 2], 0.0005);
  assert.equal(groups.length, 2);
});

test("other base solids and axes build closed spheres", () => {
  for (const base of ["octahedron", "tetrahedron"])
    for (const nu of [1, 2, 3, 4]) {
      const { analysis } = dome({ frequency: nu, base });
      assert.equal(analysis.totals.eulerCharacteristic, 2, `${base} ${nu}V`);
    }
  for (const axis of ["vertex", "edge", "face"]) {
    const { analysis } = dome({ frequency: 3, axis });
    assert.equal(analysis.totals.eulerCharacteristic, 2, axis);
  }
});

test("a door through the base ring does not count as base unevenness", () => {
  const sphere = buildGeodesicSphere({ frequency: 5 });
  const planes = [{ normal: UP, offset: -0.24 }, { normal: [-1, 0, 0], offset: -0.8 }];
  const cut = cutSphere(sphere, planes, "plane");
  const analysis = analyzeDome(cut, { radius: 12, tolerance: 1e-6, planes });
  assert.ok(analysis.totals.baseUnevenness < 1e-9);
});
