# Geodesic Dome Calculator

Design a geodesic dome in the browser and get everything needed to build it: struts, hubs, panels, skin, angles, area, volume and a cut list. It is live at **https://ronrey.github.io/GeodesicDomeCalculator/**. There is no install and no build step.

Version 2 replaces the two earlier single-page calculators, this one and [geodesicStrutCalulator](https://github.com/ronrey/geodesicStrutCalulator). The first version is still at [`legacy-v1.html`](legacy-v1.html).

## What it does

**Shape**
- Base solid: icosahedron, octahedron or tetrahedron.
- Class I (alternate) at any frequency; Class II (triacon) at even frequencies.
- **Axis**: put a vertex (5-way hub), a face or an edge on top. Spin about the axis, or tilt it.

**Cuts on great and lesser circles**
- *Along hub rows*: keeps whole triangles, so the base follows existing struts (the classic 3/8, 1/2, 5/8 domes). A list shows every row. Rows that make a slightly uneven base, like 3V 5/8, report how uneven it is.
- *Flat plane*: trims struts exactly where they cross the plane and adds hubs on the circle, so the base is flat at any height.
- *Trim planes*: any number of extra planes at any azimuth, elevation and distance. A plane through the centre cuts on a great circle; anywhere else it cuts on a lesser circle. Use them for doors, walls, or a dome set against a building.

**Struts, hubs, panels**
- Strut types by length, with a tolerance you set. Labels run A–Z, then AA… For each type: chord factor, end angle (how far the strut dips below the hub's tangent plane) and dihedral angle. Cut length after the hub offset.
- Hub types by valence and the order of strut types around them. For each hub: the angle between neighbouring struts, and how far each strut dips.
- Panel types by edge types, plus corner angles for clipped panels. Mirror-image (left and right) panels are counted separately. For each type: edge lengths, angles and area.
- Click anything in the 3D view, or any table row, to see its details and light up everything of the same type.

**Skin**
- Panels of any thickness and standoff. Every edge is mitred on the plane that bisects the fold between neighbouring panels, so outer faces meet edge to edge. Edges on a cut sit flat on it. For each panel type you get inner and outer edge lengths, the bevel on each edge, corner angles and area.
- Full-size SVG templates (true inches or millimetres) and a printable STL of the panels.

**Measures**
- Height, floor area, floor diameter and rim, surface area, enclosed volume. Each is compared with the smooth spherical cap.
- Total strut length, and how many stock sticks the struts take (first-fit decreasing, with kerf).

**Views and output**
- 3D, side, top, below and inside views. Toggle struts, hubs, panels, skin, the ghost sphere, the cut circles and the axis. Fullscreen.
- Exports: strut types, every strut, hubs (with coordinates) and panels as CSV. Frame as OBJ, skin as STL, panel templates as SVG, everything as JSON, and a PNG of the view.
- The URL holds the whole design, so *Copy link* shares the exact dome.

## Accuracy

`npm test` (Node 20 or later, no dependencies) checks the geometry against published tables and known invariants:

- 2V, 3V and 4V chord factors match the published tables, e.g. 4V: 0.25318, 0.29453, 0.29524, 0.29859, 0.31287, 0.32492.
- Part counts match: 3V 5/8 is 30/55/80 struts; the 4V hemisphere is 250 struts and 91 hubs.
- V = 10ν²+2, E = 30ν², F = 20ν² for Class I spheres; T = 3(ν/2)² for Class II.
- Every dome is a disc (Euler characteristic 1); a plane-cut base is flat to 1e-9.
- Volume and area approach the spherical cap as the frequency goes up.
- Neighbouring skin panels share one bevel line.

## Code

```
index.html            page and layout
css/app.css
src/app.js            controls, tables, inspector, exports; state in the URL hash
src/viewer.js         three.js view (loaded from a CDN through an import map), picking
src/export.js         CSV, OBJ, STL, SVG, JSON
src/format.js         units, feet-and-inches fractions, sphere fractions
src/geom/vec.js       vector maths
src/geom/polyhedra.js base solids and their symmetry axes
src/geom/geodesic.js  Class I / II subdivision and orientation
src/geom/slice.js     great- and lesser-circle cuts
src/geom/analyze.js   struts, hubs, panels, openings, area, volume
src/geom/skin.js      beveled panels by plane intersection
src/geom/cutlist.js   stock packing
test/                 node --test
```

To run it locally, serve the folder (for example `python3 -m http.server`) and open it in a browser. ES modules don't load from `file://`.
