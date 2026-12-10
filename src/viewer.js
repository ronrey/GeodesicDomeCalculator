// The 3D view: struts, hubs, panels and skin as pickable meshes, plus the cut planes,
// their circles on the sphere, the symmetry axis and a ghost of the uncut sphere.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { panelSolids } from "./export.js";

const UP = new THREE.Vector3(0, 1, 0);
const DIM = new THREE.Color("#1b2433");

export class DomeViewer {
  constructor(container, { onPick, onHover } = {}) {
    this.container = container;
    this.onPick = onPick ?? (() => {});
    this.onHover = onHover ?? (() => {});
    this.options = {
      showStruts: true, showHubs: true, showPanels: true, showSkin: false,
      showGhost: true, showPlanes: true, showAxis: true, panelOpacity: 0.55, strutScale: 1,
    };
    this.highlighted = null;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.append(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener("change", () => this.requestRender());

    this.scene.add(new THREE.HemisphereLight("#dfe9ff", "#1a1f2b", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 1.8);
    sun.position.set(3, -4, 6);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight("#9fb6ff", 0.6);
    fill.position.set(-4, 3, -2);
    this.scene.add(fill);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.#bindPointer();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  requestRender() {
    if (this.pendingFrame) return;
    this.pendingFrame = requestAnimationFrame(() => {
      this.pendingFrame = null;
      this.renderer.render(this.scene, this.camera);
    });
  }

  /**
   * @param {object} model
   * @param {object} model.analysis
   * @param {object} model.skin
   * @param {{normal:number[], offset:number}[]} model.planes   offsets in display units
   * @param {number[][][]} model.ghostEdges  struts of the uncut sphere, display units
   * @param {{struts:Map, panels:Map, hubs:Map}} model.colors  type label → css colour
   */
  setModel(model) {
    const firstModel = !this.model;
    const radiusChanged = this.model && this.model.analysis.radius !== model.analysis.radius;
    this.model = model;
    this.#rebuild();
    if (firstModel || radiusChanged) this.view("iso");
    this.requestRender();
  }

  setOptions(options) {
    Object.assign(this.options, options);
    if (this.model) this.#rebuild();
  }

  /** Emphasise some objects: { kind: "strut"|"hub"|"panel", ids: Set, related: Set } or null. */
  highlight(selection) {
    this.highlighted = selection;
    this.#applyColors();
    this.requestRender();
  }

  view(preset) {
    const r = this.model ? this.model.analysis.radius : 1;
    const target = new THREE.Vector3(0, 0, this.model ? this.#centreHeight() : 0);
    const distance = r * 3.4;
    const directions = {
      iso: new THREE.Vector3(1, -1.6, 0.9),
      side: new THREE.Vector3(0, -1, 0.0001),
      top: new THREE.Vector3(0.0001, -0.0001, 1),
      bottom: new THREE.Vector3(0.0001, -0.0001, -1),
      inside: null,
    };
    if (preset === "inside") {
      this.camera.position.set(0, -r * 0.05, target.z * 0.2);
      this.controls.target.set(0, 0, r * 0.6);
    } else {
      const dir = directions[preset].normalize();
      this.camera.position.copy(target).addScaledVector(dir, distance);
      this.controls.target.copy(target);
    }
    this.camera.near = r * 0.002;
    this.camera.far = r * 50;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  snapshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  #centreHeight() {
    const zs = this.model.analysis.hubs.map((h) => h.position[2]);
    return (Math.max(...zs) + Math.min(...zs)) / 2;
  }

  #rebuild() {
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      child.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) [].concat(o.material).forEach((m) => m.dispose());
      });
    }
    const { analysis } = this.model;
    const r = analysis.radius;
    const strutRadius = r * 0.0065 * this.options.strutScale;
    this.pickables = [];

    if (this.options.showStruts) this.#addStruts(strutRadius);
    if (this.options.showHubs) this.#addHubs(strutRadius * 1.9);
    if (this.options.showPanels) this.#addPanels();
    if (this.options.showSkin && this.model.skin.thickness > 0) this.#addSkin();
    if (this.options.showGhost) this.#addGhost();
    if (this.options.showPlanes) this.#addPlanes();
    if (this.options.showAxis) this.#addAxis();
    this.#applyColors();
    this.requestRender();
  }

  #addStruts(radius) {
    const { struts, hubs } = this.model.analysis;
    const mesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1, 1, 1, 10, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.1 }),
      struts.length,
    );
    const matrix = new THREE.Matrix4();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const q = new THREE.Quaternion();
    struts.forEach((s, i) => {
      a.fromArray(hubs[s.a].position);
      b.fromArray(hubs[s.b].position);
      const dir = b.clone().sub(a);
      q.setFromUnitVectors(UP, dir.clone().normalize());
      matrix.compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(radius, dir.length(), radius));
      mesh.setMatrixAt(i, matrix);
    });
    mesh.userData.kind = "strut";
    this.strutMesh = mesh;
    this.root.add(mesh);
    this.pickables.push(mesh);
  }

  #addHubs(radius) {
    const { hubs } = this.model.analysis;
    const mesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.3 }),
      hubs.length,
    );
    const matrix = new THREE.Matrix4();
    hubs.forEach((h, i) => {
      matrix.makeScale(radius, radius, radius).setPosition(...h.position);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.userData.kind = "hub";
    this.hubMesh = mesh;
    this.root.add(mesh);
    this.pickables.push(mesh);
  }

  #addPanels() {
    const { faces } = this.model.analysis;
    const positions = [];
    const triangleFace = [];
    for (const face of faces) {
      for (let i = 1; i < face.points.length - 1; i++) {
        positions.push(...face.points[0], ...face.points[i], ...face.points[i + 1]);
        triangleFace.push(face.id);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3));
    geometry.computeVertexNormals();
    const opacity = this.options.panelOpacity;
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, side: THREE.DoubleSide, transparent: opacity < 1, opacity,
      roughness: 0.75, flatShading: true, depthWrite: opacity >= 1,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    }));
    mesh.userData = { kind: "panel", triangleFace };
    this.panelMesh = mesh;
    this.root.add(mesh);
    this.pickables.push(mesh);
  }

  #addSkin() {
    const positions = [];
    const triangleFace = [];
    panelSolids(this.model.skin).forEach((solid, faceId) => {
      for (const tri of solid.triangles) {
        for (const p of tri) positions.push(...p);
        triangleFace.push(faceId);
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.85, flatShading: true, side: THREE.DoubleSide,
    }));
    mesh.userData = { kind: "panel", triangleFace };
    this.skinMesh = mesh;
    this.root.add(mesh);
    this.pickables.push(mesh);
  }

  #addGhost() {
    const positions = this.model.ghostEdges.flat(2);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    this.root.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color: "#5a6b8c", transparent: true, opacity: 0.18, depthWrite: false,
    })));
  }

  #addPlanes() {
    const r = this.model.analysis.radius;
    this.model.planes.forEach((plane, index) => {
      const normal = new THREE.Vector3(...plane.normal);
      const d = plane.offset;
      if (Math.abs(d) >= r) return;
      const circleRadius = Math.sqrt(r * r - d * d);
      const centre = normal.clone().multiplyScalar(d);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      const colour = index === 0 ? "#f5c451" : "#ff7a7a";

      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(circleRadius * 1.25, 96),
        new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }),
      );
      disc.position.copy(centre);
      disc.quaternion.copy(q);
      this.root.add(disc);

      // The great or lesser circle where this plane meets the sphere.
      const ring = [];
      for (let i = 0; i <= 192; i++) {
        const t = (i / 192) * Math.PI * 2;
        ring.push(new THREE.Vector3(Math.cos(t) * circleRadius, Math.sin(t) * circleRadius, 0).applyQuaternion(q).add(centre));
      }
      this.root.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(ring),
        new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.9 }),
      ));
    });
  }

  #addAxis() {
    const r = this.model.analysis.radius;
    const axis = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -r * 1.25), new THREE.Vector3(0, 0, r * 1.3)]),
      new THREE.LineDashedMaterial({ color: "#7dd3fc", dashSize: r * 0.04, gapSize: r * 0.025, transparent: true, opacity: 0.7 }),
    );
    axis.computeLineDistances();
    this.root.add(axis);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(r * 0.02, r * 0.06, 12), new THREE.MeshBasicMaterial({ color: "#7dd3fc" }));
    tip.position.set(0, 0, r * 1.3);
    tip.rotation.x = Math.PI / 2;
    this.root.add(tip);
  }

  #applyColors() {
    if (!this.model) return;
    const { analysis, colors } = this.model;
    const sel = this.highlighted;
    const shade = (kind, id, base) => {
      const color = new THREE.Color(base);
      if (!sel) return color;
      if (sel.kind === kind && sel.ids.has(id)) return new THREE.Color("#ffffff");
      if (sel.kind === kind && sel.related.has(id)) return color.offsetHSL(0, 0, 0.12);
      return color.lerp(DIM, 0.78);
    };

    if (this.strutMesh) {
      analysis.struts.forEach((s, i) => this.strutMesh.setColorAt(i, shade("strut", s.id, colors.struts.get(s.type))));
      this.strutMesh.instanceColor.needsUpdate = true;
    }
    if (this.hubMesh) {
      analysis.hubs.forEach((h, i) => this.hubMesh.setColorAt(i, shade("hub", h.index, colors.hubs.get(h.type))));
      this.hubMesh.instanceColor.needsUpdate = true;
    }
    for (const mesh of [this.panelMesh, this.skinMesh]) {
      if (!mesh || !mesh.parent) continue;
      const attribute = mesh.geometry.getAttribute("color");
      const perFace = new Map();
      mesh.userData.triangleFace.forEach((faceId, t) => {
        if (!perFace.has(faceId)) perFace.set(faceId, shade("panel", faceId, colors.panels.get(analysis.faces[faceId].type)));
        const c = perFace.get(faceId);
        for (let k = 0; k < 3; k++) attribute.setXYZ(t * 3 + k, c.r, c.g, c.b);
      });
      attribute.needsUpdate = true;
    }
  }

  #pick(event) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const live = (this.pickables ?? []).filter((m) => m.parent);
    const hits = this.raycaster.intersectObjects(live, false);
    if (!hits.length) return null;
    // Prefer the slim things (hubs, struts) when they are about as near as the panel behind them.
    const nearest = hits[0].distance;
    const slim = hits.find((h) => h.object.userData.kind !== "panel" && h.distance - nearest < this.model.analysis.radius * 0.02);
    const hit = slim ?? hits[0];
    const kind = hit.object.userData.kind;
    const id = kind === "panel" ? hit.object.userData.triangleFace[hit.faceIndex] : hit.instanceId;
    return { kind, id };
  }

  #bindPointer() {
    const canvas = this.renderer.domElement;
    let down = null;
    canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      this.onPick(this.#pick(e));
    });
    let queued = null;
    canvas.addEventListener("pointermove", (e) => {
      if (e.buttons) { this.onHover(null); return; }
      queued = e;
      if (this.hoverFrame) return;
      this.hoverFrame = requestAnimationFrame(() => {
        this.hoverFrame = null;
        const hit = this.#pick(queued);
        const rect = canvas.getBoundingClientRect();
        this.onHover(hit && { ...hit, x: queued.clientX - rect.left, y: queued.clientY - rect.top });
      });
    });
    canvas.addEventListener("pointerleave", () => this.onHover(null));
  }
}

/** Evenly spread, readable colours for n types (golden-angle hues). */
export function typePalette(labels, { saturation = 0.7, lightness = 0.6, offset = 0 } = {}) {
  const map = new Map();
  labels.forEach((label, i) => {
    const hue = (offset + i * 137.508) % 360;
    map.set(label, `hsl(${hue.toFixed(1)}, ${saturation * 100}%, ${lightness * 100}%)`);
  });
  return map;
}
