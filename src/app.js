// Glue: controls → geometry → viewer, tables, inspector and exports. State lives in the URL hash.
import { buildGeodesicSphere } from "./geom/geodesic.js";
import { cutSphere, nodeRows, planeFromAngles } from "./geom/slice.js";
import { analyzeDome } from "./geom/analyze.js";
import { skinPanels } from "./geom/skin.js";
import { packStock } from "./geom/cutlist.js";
import { scale, dot } from "./geom/vec.js";
import { formatLength, formatArea, formatVolume, formatAngle, formatNumber, describeFraction, UNITS } from "./format.js";
import * as exporters from "./export.js";
import { DomeViewer, typePalette } from "./viewer.js";

const DEFAULTS = {
  base: "icosahedron", geodesicClass: "I", frequency: 4, axis: "vertex", spin: 0, tilt: 0,
  diameter: 24, unit: "ft", lengthStyle: "decimal", tolerance: 0.001,
  cutMode: "nodes", fraction: 0.5, extraPlanes: [],
  hubOffset: 0, thickness: 0.0625, standoff: 0, stockLength: 10, kerf: 0.01,
};
const NUMERIC = ["frequency", "spin", "tilt", "diameter", "tolerance", "fraction", "hubOffset", "thickness", "standoff", "stockLength", "kerf"];

const $ = (id) => document.getElementById(id);
const state = loadState();
let view = { tab: "struts", selection: null };
let model = null;
let sphereCache = { key: null, sphere: null };

const viewer = new DomeViewer($("viewer"), {
  onPick: (hit) => select(hit),
  onHover: showTooltip,
});

// ---------------------------------------------------------------------------------- state

function loadState() {
  const merged = structuredClone(DEFAULTS);
  try {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash) Object.assign(merged, JSON.parse(hash));
  } catch { /* a hand-edited or old link: fall back to defaults */ }
  return merged;
}

function saveState() {
  const changed = Object.fromEntries(Object.entries(state).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULTS[k])));
  history.replaceState(null, "", Object.keys(changed).length ? `#${encodeURIComponent(JSON.stringify(changed))}` : location.pathname);
}

function bindControls() {
  for (const key of Object.keys(DEFAULTS)) {
    const el = $(key);
    if (!el || key === "extraPlanes") continue;
    el.value = state[key];
    el.addEventListener("input", () => {
      state[key] = NUMERIC.includes(key) ? parseFloat(el.value) : el.value;
      if (key === "geodesicClass" && state.geodesicClass === "II" && state.frequency % 2) {
        state.frequency += 1;
        $("frequency").value = state.frequency;
      }
      if (key === "unit") rescaleForUnit(el.dataset.previous ?? DEFAULTS.unit, state.unit);
      el.dataset.previous = state.unit;
      update();
    });
    if (key === "unit") el.dataset.previous = state.unit;
  }
  $("rowSelect").addEventListener("input", (e) => {
    if (e.target.value === "") return;
    state.fraction = parseFloat(e.target.value);
    $("fraction").value = state.fraction;
    update();
  });
  $("addPlane").addEventListener("click", () => {
    state.extraPlanes.push({ azimuth: 0, elevation: 0, distance: 0.8 });
    update();
  });
  for (const box of document.querySelectorAll("[data-show]")) {
    box.checked = viewer.options[box.dataset.show];
    box.addEventListener("change", () => viewer.setOptions({ [box.dataset.show]: box.checked }));
  }
  for (const button of document.querySelectorAll("[data-view]"))
    button.addEventListener("click", () => viewer.view(button.dataset.view));
  for (const button of document.querySelectorAll("[data-tab]"))
    button.addEventListener("click", () => { view.tab = button.dataset.tab; renderTab(); });
  for (const button of document.querySelectorAll("[data-export]"))
    button.addEventListener("click", () => exportFile(button.dataset.export));
  $("fullscreen").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else $("viewer").requestFullscreen?.();
  });
  $("copyLink").addEventListener("click", async () => {
    await navigator.clipboard.writeText(location.href);
    $("copyLink").textContent = "Copied";
    setTimeout(() => ($("copyLink").textContent = "Copy link"), 1400);
  });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") select(null); });
}

/** Keep the physical size when the unit changes: 24 ft becomes 288 in, not 24 in. */
function rescaleForUnit(from, to) {
  const metres = { ft: 0.3048, in: 0.0254, m: 1, cm: 0.01, mm: 0.001 };
  const factor = metres[from] / metres[to];
  for (const key of ["diameter", "tolerance", "hubOffset", "thickness", "standoff", "stockLength", "kerf"]) {
    state[key] = +(state[key] * factor).toPrecision(6);
    $(key).value = state[key];
  }
}

// ------------------------------------------------------------------------------- geometry

function basePlane() {
  // The kept part is fraction f of the diameter, measured down from the crown.
  return { normal: [0, 0, 1], offset: 1 - 2 * state.fraction };
}

function trimPlanes() {
  // "Trim beyond distance d (in radii) in direction azimuth/elevation": keep n·p ≤ d.
  return state.extraPlanes.map((p) => {
    const outward = planeFromAngles({ azimuthDeg: p.azimuth, elevationDeg: p.elevation, offset: 0 }).normal;
    return { normal: scale(outward, -1), offset: -p.distance };
  });
}

function compute() {
  const shapeKey = JSON.stringify([state.base, state.geodesicClass, state.frequency, state.axis, state.spin, state.tilt]);
  if (sphereCache.key !== shapeKey) {
    sphereCache = {
      key: shapeKey,
      sphere: buildGeodesicSphere({
        base: state.base, frequency: state.frequency, geodesicClass: state.geodesicClass,
        axis: state.axis, spinDegrees: state.spin, tiltDegrees: state.tilt,
      }),
    };
  }
  const { sphere } = sphereCache;
  const rows = nodeRows(sphere.vertices, [0, 0, 1], 1e-6);

  let planes = [];
  if (state.cutMode !== "none") {
    let base = basePlane();
    if (state.cutMode === "nodes") {
      // Snap to the hub row nearest the slider; include that row (cut a hair beneath it).
      const nearest = rows.reduce((best, r) => (Math.abs(r.height - base.offset) < Math.abs(best.height - base.offset) ? r : best));
      base = { ...base, offset: nearest.height - 1e-6 };
    }
    planes = [base, ...trimPlanes()];
  }
  const cut = cutSphere(sphere, planes, state.cutMode === "nodes" ? "nodes" : "plane");
  if (!cut.faces.length) throw new Error("Nothing is left after these cuts.");

  const radius = state.diameter / 2;
  const analysis = analyzeDome(cut, { radius, tolerance: state.tolerance, hubOffset: state.hubOffset, planes });
  const skin = skinPanels(analysis, { thickness: state.thickness, standoff: state.standoff, planes });

  const edges = new Set();
  const ghostEdges = [];
  for (const face of sphere.faces) {
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (edges.has(key)) return;
      edges.add(key);
      ghostEdges.push([scale(sphere.vertices[a], radius), scale(sphere.vertices[b], radius)]);
    });
  }

  return {
    sphere, rows, planes, analysis, skin, ghostEdges,
    displayPlanes: planes.map((p) => ({ normal: p.normal, offset: p.offset * radius })),
    colors: {
      struts: typePalette(analysis.strutTypes.map((t) => t.label), { offset: 8 }),
      panels: typePalette(analysis.faceTypes.map((t) => t.label), { saturation: 0.45, lightness: 0.55, offset: 200 }),
      hubs: typePalette(analysis.hubTypes.map((t) => t.label), { saturation: 0.25, lightness: 0.82, offset: 40 }),
    },
  };
}

function update() {
  saveState();
  $("frequency").min = state.geodesicClass === "II" ? 2 : 1;
  $("frequency").step = state.geodesicClass === "II" ? 2 : 1;
  $("baseControls").hidden = state.cutMode === "none";
  try {
    model = compute();
    $("error").hidden = true;
  } catch (error) {
    $("error").textContent = error.message;
    $("error").hidden = false;
    return;
  }
  view.selection = null;
  viewer.highlight(null);
  viewer.setModel({
    analysis: model.analysis, skin: model.skin, planes: model.displayPlanes,
    ghostEdges: model.ghostEdges, colors: model.colors,
  });
  renderRowSelect();
  renderExtraPlanes();
  renderHeadline();
  renderOverview();
  renderTab();
  renderInspector();
}

// -------------------------------------------------------------------------------- display

const len = (v) => formatLength(v, state.unit, { style: state.lengthStyle });
const unitShort = () => UNITS[state.unit].short;

function renderHeadline() {
  const { totals } = model.analysis;
  const fraction = state.cutMode === "none" ? "sphere" : `${describeFraction(totals.height / state.diameter)} sphere`;
  $("headline").textContent =
    `${state.frequency}V ${state.base} · Class ${state.geodesicClass} · ${fraction} · ` +
    `${totals.struts} struts in ${totals.strutTypes} lengths · ${totals.hubs} hubs · ${totals.panels} panels`;
}

function renderRowSelect() {
  const select = $("rowSelect");
  const current = state.fraction;
  const options = model.rows
    .map((row) => ({ fraction: (1 - row.height) / 2, count: row.count }))
    .filter((r) => r.fraction > 0.02 && r.fraction < 0.98);
  select.innerHTML = `<option value="">— choose —</option>` + options.map((r) =>
    `<option value="${r.fraction.toFixed(6)}">${describeFraction(r.fraction)} · ${r.count} hubs</option>`).join("");
  const match = options.find((r) => Math.abs(r.fraction - current) < 5e-4);
  select.value = match ? match.fraction.toFixed(6) : "";
  $("fraction").value = current;
  const actual = state.cutMode === "nodes" ? model.analysis.totals.height / state.diameter : current;
  $("fractionOut").textContent = describeFraction(actual);
}

function renderExtraPlanes() {
  const holder = $("extraPlanes");
  holder.innerHTML = state.extraPlanes.map((p, i) => `
    <div class="plane-card" data-plane="${i}">
      <header><span>Trim plane ${i + 1} · ${Math.abs(p.distance) < 1e-9 ? "great circle" : "lesser circle"}</span><button class="small" data-remove="${i}">Remove</button></header>
      <div class="row3">
        <label>Azimuth °<input type="number" step="1" data-field="azimuth" value="${p.azimuth}"></label>
        <label>Elevation °<input type="number" step="1" data-field="elevation" value="${p.elevation}"></label>
        <label>Distance (R)<input type="number" step="0.01" min="-1" max="1" data-field="distance" value="${p.distance}"></label>
      </div>
    </div>`).join("");
  holder.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => {
    state.extraPlanes.splice(+b.dataset.remove, 1);
    update();
  }));
  holder.querySelectorAll("[data-field]").forEach((input) => input.addEventListener("change", () => {
    const i = +input.closest("[data-plane]").dataset.plane;
    state.extraPlanes[i][input.dataset.field] = parseFloat(input.value) || 0;
    update();
  }));
}

function renderOverview() {
  const { totals, openings } = model.analysis;
  const { sphere } = totals;
  const u = state.unit;
  const pct = (a, b) => `${((a / b) * 100).toFixed(1)}% of the smooth cap`;
  const isFull = state.cutMode === "none";
  // The smooth-cap comparison only means something for a single horizontal cut.
  const compareToCap = !isFull && state.extraPlanes.length === 0;
  const cards = [
    ["Height", len(totals.height), isFull ? "full sphere" : describeFraction(totals.height / state.diameter) + " of the diameter"],
    ["Floor", isFull ? "—" : formatArea(totals.floorArea, u), isFull ? "" : `⌀ ${len(totals.floorDiameter)} · rim ${len(totals.floorPerimeter)}`],
    ["Surface", formatArea(totals.surfaceArea, u), compareToCap ? pct(totals.surfaceArea, sphere.capArea) : ""],
    ["Volume", formatVolume(totals.volume, u), compareToCap ? pct(totals.volume, sphere.capVolume) : ""],
    ["Struts", `${totals.struts}`, `${totals.strutTypes} lengths · ${len(totals.totalStrutLength)} total`],
    ["Hubs", `${totals.hubs}`, `${totals.hubTypes} types`],
    ["Panels", `${totals.panels}`, `${totals.panelTypes} types`],
    ["Skin", formatArea(model.skin.totals.outerArea, u), state.thickness > 0 ? `${formatVolume(model.skin.totals.materialVolume, u)} of material` : "set a thickness"],
  ];
  if (totals.baseUnevenness > 1e-9)
    cards.push(["Base unevenness", len(totals.baseUnevenness), "hubs on the floor ring are not level"]);
  if (openings.length > 1) cards.push(["Openings", `${openings.length}`, "floor and trimmed openings"]);
  $("overview").innerHTML = cards.map(([k, v, s]) =>
    `<div class="card"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join("");
}

function swatch(color) {
  return `<span class="swatch" style="background:${color}"></span>`;
}

function renderTab() {
  document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === view.tab));
  const body = $("tabBody");
  const { analysis, skin, colors } = model;
  const sel = view.selection;
  const selectedType = sel && typeOfSelection(sel);

  if (view.tab === "struts") {
    body.innerHTML = `<p class="note">Lengths run centre to centre between hubs. Cut length takes off the hub offset at each end. End angle: how far the strut dips below the hub's tangent plane. Dihedral: the inside angle between the two panels on this strut. Click a row to light that type up in the 3D view.</p>
    <table><thead><tr><th>Type</th><th class="n">Length</th><th class="n">Cut length</th><th class="n">Qty</th><th class="n">Chord factor</th><th class="n">End angle</th><th class="n">Dihedral</th><th class="n">On dome edge</th></tr></thead><tbody>
    ${analysis.strutTypes.map((t) => `<tr data-pick="strut-type:${t.label}" class="${selectedType === "strut:" + t.label ? "selected" : ""}">
      <td>${swatch(colors.struts.get(t.label))}<b>${t.label}</b></td><td class="n">${len(t.length)}</td><td class="n">${len(t.cutLength)}</td>
      <td class="n">${t.count}</td><td class="n">${formatNumber(t.chordFactor)}</td><td class="n">${formatAngle(t.endAngle)}</td>
      <td class="n">${formatAngle(t.dihedral)}</td><td class="n">${t.boundaryCount || ""}</td></tr>`).join("")}
    </tbody></table>`;
  } else if (view.tab === "hubs") {
    body.innerHTML = `<p class="note">Hubs are grouped by how many struts they hold and the order of strut types around them. Angles are measured around the hub, between neighbouring struts, in its tangent plane.</p>
    <table><thead><tr><th>Type</th><th class="n">Struts</th><th class="n">Qty</th><th>Strut types in order</th><th>Angles between struts</th><th>Where</th></tr></thead><tbody>
    ${analysis.hubTypes.map((t) => {
      const sample = analysis.hubs[t.sampleHub];
      return `<tr data-pick="hub-type:${t.label}" class="${selectedType === "hub:" + t.label ? "selected" : ""}">
      <td>${swatch(colors.hubs.get(t.label))}<b>${t.label}</b></td><td class="n">${t.valence}</td><td class="n">${t.count}</td>
      <td><code>${sample.spokes.map((s) => s.type).join(" ")}</code></td>
      <td><code>${sample.spokes.map((s) => s.gapToNext.toFixed(1) + "°").join(" ")}</code></td>
      <td>${t.onCut ? "on a cut" : t.onEdge ? "dome edge" : "sphere"}</td></tr>`;
    }).join("")}
    </tbody></table>`;
  } else if (view.tab === "panels") {
    body.innerHTML = `<p class="note">Panels are grouped by the strut types around them; clipped panels on a plane cut are also matched by corner angles. Left and right are mirror images. A panel you can flip over serves as either.</p>
    <table><thead><tr><th>Type</th><th></th><th class="n">Qty</th><th class="n">L / R</th><th>Edges</th><th>Edge lengths</th><th>Corner angles</th><th class="n">Area</th></tr></thead><tbody>
    ${analysis.faceTypes.map((t) => `<tr data-pick="panel-type:${t.label}" class="${selectedType === "panel:" + t.label ? "selected" : ""}">
      <td>${swatch(colors.panels.get(t.label))}<b>${t.label}</b></td><td>${miniShape(skin.types.find((s) => s.label === t.label).template.outer)}</td>
      <td class="n">${t.count}</td><td class="n">${t.left || t.right ? `${t.left} / ${t.right}` : "—"}</td>
      <td><code>${t.edgeTypes.join(" ")}</code></td><td><code>${t.edgeLengths.map(len).join(" · ")}</code></td>
      <td><code>${t.angles.map((a) => a.toFixed(2) + "°").join(" ")}</code></td><td class="n">${formatArea(t.area, state.unit)}</td></tr>`).join("")}
    </tbody></table>`;
  } else if (view.tab === "skin") {
    const t = skin.totals;
    body.innerHTML = `<p class="note">Sheet panels ${len(state.thickness)} thick, ${len(state.standoff)} off the hub-centre plane. Each edge is mitred on the plane that bisects the fold to its neighbour, so outer faces meet edge to edge. Edges on a cut sit flat on the cut. Bevels are measured from square. Outer covering: <b>${formatArea(t.outerArea, state.unit)}</b>; material: <b>${formatVolume(t.materialVolume, state.unit)}</b>. Export the full-size templates as SVG.</p>
    <table><thead><tr><th>Panel</th><th class="n">Qty</th><th>Outer edges</th><th>Inner edges</th><th>Edge bevels</th><th>Outer corner angles</th><th class="n">Outer area</th></tr></thead><tbody>
    ${skin.types.map((s) => `<tr data-pick="panel-type:${s.label}" class="${selectedType === "panel:" + s.label ? "selected" : ""}">
      <td>${swatch(colors.panels.get(s.label))}<b>${s.label}</b></td><td class="n">${s.count}</td>
      <td><code>${s.outerLengths.map(len).join(" · ")}</code></td><td><code>${s.innerLengths.map(len).join(" · ")}</code></td>
      <td><code>${s.joints.map((j) => `${j.bevel.toFixed(2)}°${j.kind === "cut" ? "ᶜ" : j.kind === "square" ? "ˢ" : ""}`).join(" ")}</code></td>
      <td><code>${s.outerAngles.map((a) => a.toFixed(2) + "°").join(" ")}</code></td><td class="n">${formatArea(s.outerArea, state.unit)}</td></tr>`).join("")}
    </tbody></table><p class="note">ᶜ cut flat to a cut plane · ˢ square edge on the dome's rim</p>`;
  } else if (view.tab === "cutlist") {
    const pieces = analysis.strutTypes.map((t) => ({ label: t.label, length: t.cutLength, count: t.count }));
    const packed = packStock(pieces, state.stockLength, state.kerf);
    body.innerHTML = `<p class="note">Struts cut from ${len(state.stockLength)} stock with a ${len(state.kerf)} kerf, longest first, each into the first stick it fits. Change the stock length, kerf and hub offset under Build.</p>
    ${packed.tooLong.length ? `<p class="note warn">Longer than the stock: ${packed.tooLong.join(", ")}</p>` : ""}
    <div class="cards" style="margin-bottom:10px">
      <div class="card"><div class="k">Sticks</div><div class="v">${packed.sticks}</div><div class="s">${len(state.stockLength)} each</div></div>
      <div class="card"><div class="k">Yield</div><div class="v">${(packed.efficiency * 100).toFixed(1)}%</div><div class="s">of stock ends up in struts</div></div>
      <div class="card"><div class="k">Strut length</div><div class="v">${len(model.analysis.totals.totalCutLength)}</div><div class="s">after hub offsets</div></div>
    </div>
    <table><thead><tr><th class="n">Sticks</th><th>Cut each into</th><th class="n">Used</th><th class="n">Offcut</th></tr></thead><tbody>
    ${packed.patterns.map((p) => `<tr><td class="n">${p.count}</td><td><code>${p.pieces.join(" + ")}</code></td><td class="n">${len(p.used)}</td><td class="n">${len(p.offcut)}</td></tr>`).join("")}
    </tbody></table>`;
  } else {
    body.innerHTML = "";
    body.append($("aboutTemplate").content.cloneNode(true));
  }

  body.querySelectorAll("[data-pick]").forEach((row) => row.addEventListener("click", () => {
    const [kind, label] = row.dataset.pick.split(":");
    selectType(kind.replace("-type", ""), label);
  }));
}

function miniShape(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  const s = Math.max(w, h) || 1;
  const d = points.map(([x, y], i) => `${i ? "L" : "M"}${((x - Math.min(...xs)) / s * 60 + 5 + (60 - w / s * 60) / 2).toFixed(2)},${(49 - (y - Math.min(...ys)) / s * 44 - (44 - h / s * 44) / 2).toFixed(2)}`).join(" ");
  return `<svg class="mini" viewBox="0 0 70 54"><path d="${d} Z"/></svg>`;
}

// ------------------------------------------------------------------------------ selection

function typeOfSelection(sel) {
  const { analysis } = model;
  const label = sel.kind === "strut" ? analysis.struts[sel.id]?.type
    : sel.kind === "hub" ? analysis.hubs[sel.id]?.type
    : analysis.faces[sel.id]?.type;
  return `${sel.kind}:${label}`;
}

function membersOf(kind, label) {
  const { analysis } = model;
  const list = kind === "strut" ? analysis.struts : kind === "hub" ? analysis.hubs : analysis.faces;
  return new Set(list.filter((x) => x.type === label).map((x) => x.id ?? x.index));
}

function select(hit) {
  view.selection = hit;
  if (!hit) viewer.highlight(null);
  else {
    const label = typeOfSelection(hit).split(":")[1];
    viewer.highlight({ kind: hit.kind, ids: new Set([hit.id]), related: membersOf(hit.kind, label) });
    const tab = { strut: "struts", hub: "hubs", panel: "panels" }[hit.kind];
    if (view.tab !== tab && view.tab !== "skin") view.tab = tab;
  }
  renderTab();
  renderInspector();
}

function selectType(kind, label) {
  const members = membersOf(kind, label);
  view.selection = { kind, id: [...members][0], wholeType: true };
  viewer.highlight({ kind, ids: members, related: members });
  renderTab();
  renderInspector();
}

function renderInspector() {
  const box = $("inspector");
  const sel = view.selection;
  if (!sel || !model) { box.hidden = true; return; }
  const { analysis, skin } = model;
  const rows = [];
  let title = "";
  const baseHeight = state.cutMode === "none" ? -analysis.radius : (model.planes[0]?.offset ?? -1) * analysis.radius;

  if (sel.kind === "strut") {
    const s = analysis.struts[sel.id];
    const type = analysis.strutTypes.find((t) => t.label === s.type);
    title = sel.wholeType ? `Strut type ${s.type} · ${type.count}` : `Strut ${s.type} · #${s.id}`;
    rows.push(["Length", len(s.length)], ["Cut length", len(s.cutLength)], ["Chord factor", formatNumber(s.length / analysis.radius)],
      ["Central angle", formatAngle(s.centralAngle)], ["End angles", `${formatAngle(s.endAngles[0])} / ${formatAngle(s.endAngles[1])}`],
      ["Dihedral", formatAngle(s.dihedral)], ["Panel bevel", s.fold === null ? "—" : formatAngle(s.fold / 2)],
      ["Hubs", `${analysis.hubs[s.a].type} #${s.a} – ${analysis.hubs[s.b].type} #${s.b}`], ["On dome edge", s.boundary ? "yes" : "no"]);
  } else if (sel.kind === "hub") {
    const h = analysis.hubs[sel.id];
    const type = analysis.hubTypes.find((t) => t.label === h.type);
    title = sel.wholeType ? `Hub type ${h.type} · ${type.count}` : `Hub ${h.type} · #${h.index}`;
    rows.push(["Struts", `${h.valence}`], ["On the sphere", h.onSphere ? "yes" : "no, on a cut"]);
    if (!sel.wholeType)
      rows.push(["Height above floor", len(h.position[2] - baseHeight)], ["Position", h.position.map((c) => c.toFixed(3)).join(", ")]);
    h.spokes.forEach((s, i) => {
      const strut = analysis.struts[s.strut];
      const end = strut.a === h.index ? strut.endAngles[0] : strut.endAngles[1];
      rows.push([`${i + 1}. ${s.type}`, `dips ${formatAngle(end)} · next ${formatAngle(s.gapToNext)}`]);
    });
  } else {
    const f = analysis.faces[sel.id];
    const type = analysis.faceTypes.find((t) => t.label === f.type);
    const panel = skin.panels[f.id];
    title = sel.wholeType ? `Panel type ${f.type} · ${type.count}` : `Panel ${f.type} · #${f.id}`;
    rows.push(["Sides", `${f.points.length}`], ["Edges", f.edgeTypes.join(" ")], ["Frame edges", f.edgeLengths.map(len).join(" · ")],
      ["Corner angles", f.angles.map((a) => a.toFixed(2) + "°").join(" ")], ["Area", formatArea(f.area, state.unit)],
      ["Hand", f.handedness === "either" ? "symmetric" : f.handedness]);
    if (state.thickness > 0) rows.push(["Outer edges", panel.outerLengths.map(len).join(" · ")], ["Bevels", panel.joints.map((j) => j.bevel.toFixed(2) + "°").join(" ")]);
  }
  box.innerHTML = `<h3><span>${title}</span><button id="closeInspector" title="Close (Esc)">✕</button></h3>
    <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
  box.hidden = false;
  $("closeInspector").addEventListener("click", () => select(null));
}

function showTooltip(hit) {
  const tip = $("tooltip");
  if (!hit || !model) { tip.hidden = true; return; }
  const { analysis } = model;
  const text = hit.kind === "strut" ? `Strut ${analysis.struts[hit.id].type} · ${len(analysis.struts[hit.id].length)}`
    : hit.kind === "hub" ? `Hub ${analysis.hubs[hit.id].type} · ${analysis.hubs[hit.id].valence} struts`
    : `Panel ${analysis.faces[hit.id].type} · ${formatArea(analysis.faces[hit.id].area, state.unit)}`;
  tip.textContent = text;
  tip.style.left = `${hit.x}px`;
  tip.style.top = `${hit.y}px`;
  tip.hidden = false;
}

// -------------------------------------------------------------------------------- exports

function exportFile(kind) {
  const { analysis, skin } = model;
  const stem = `dome_${state.frequency}V_${state.geodesicClass}_${state.diameter}${state.unit}`;
  const u = state.unit;
  const files = {
    struts: () => [`${stem}_strut_types.csv`, exporters.strutsCsv(analysis, u), "text/csv"],
    strutList: () => [`${stem}_struts.csv`, exporters.strutListCsv(analysis, u), "text/csv"],
    hubs: () => [`${stem}_hubs.csv`, exporters.hubsCsv(analysis, u), "text/csv"],
    panels: () => [`${stem}_panels.csv`, exporters.panelsCsv(analysis, skin, u), "text/csv"],
    svg: () => [`${stem}_panel_templates.svg`, exporters.panelTemplatesSvg(skin, u, state.lengthStyle), "image/svg+xml"],
    obj: () => [`${stem}_frame.obj`, exporters.frameObj(analysis), "text/plain"],
    stl: () => [`${stem}_skin.stl`, exporters.skinStl(skin), "model/stl"],
    json: () => [`${stem}.json`, exporters.geometryJson(state, analysis, skin), "application/json"],
  };
  if (kind === "png") {
    const link = Object.assign(document.createElement("a"), { href: viewer.snapshot(), download: `${stem}.png` });
    link.click();
    return;
  }
  if (kind === "stl" && !(state.thickness > 0)) {
    alert("Set a skin thickness first: the STL holds the panels as solids.");
    return;
  }
  const [name, content, type] = files[kind]();
  exporters.download(name, content, type);
}

bindControls();
update();
