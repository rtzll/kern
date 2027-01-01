import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { finish, projectGrain } from "./finish.ts";
import { contactSensor } from "./stroke.ts";
import { isPart, nodeData, type Key, type Part } from "./types.ts";
import type { Sound } from "./sound.ts";

type Material = THREE.MeshStandardMaterial;
type Palette = Record<
  "black" | "nylon" | "grey" | "pearl" | "porcelain" | "orange" | "gold" | "steel" | "copper" | "wire",
  Material
>;
type Shadow = (width: number, depth?: number) => THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
export type Inspection = ReturnType<typeof createInspection>;

// A section through a single switch. The front wall is omitted so that
// the moving leaf and spring can be seen with the housing still in place.
const plastic = (color: number, roughness = 0.38) =>
  finish(new THREE.MeshStandardMaterial({ color, roughness }), "plastic", 0.12);
const metal = (color: number, roughness = 0.24) =>
  finish(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.84 }), "metal", 0.23);
const smooth = THREE.MathUtils.smoothstep;
const tau = Math.PI * 2;

function group(parent: THREE.Object3D, name: string) {
  const g = new THREE.Group();
  g.name = name;
  parent.add(g);
  return g;
}
function mesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: Material,
  x: number,
  y: number,
  z: number,
) {
  const o = new THREE.Mesh(geometry, material);
  if (material.normalMap) projectGrain(geometry, material.metalness > 0.5);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}
function block(
  g: THREE.Object3D,
  m: Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0.005,
) {
  return mesh(g, new RoundedBoxGeometry(w, h, d, 3, r), m, x, y, z);
}
function cylinder(
  g: THREE.Object3D,
  m: Material,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  sides = 48,
) {
  return mesh(g, new THREE.CylinderGeometry(r, r, h, sides), m, x, y, z);
}
function rim(g: THREE.Object3D, m: Material, x: number, y: number, z: number, r: number, wire: number) {
  const o = mesh(g, new THREE.TorusGeometry(r, wire, 12, 56), m, x, y, z);
  o.rotation.x = Math.PI / 2;
  return o;
}

// The parts of a group only move together, so draw each material once. See
// through parts keep their own depth sorting, and animated meshes opt out.
function batch(g: THREE.Object3D) {
  const batches = new Map<Material, Part[]>();
  for (const o of g.children) {
    if (!isPart(o) || o.material.transparent || nodeData(o).moves) continue;
    const parts = batches.get(o.material);
    if (parts) parts.push(o);
    else batches.set(o.material, [o]);
  }
  for (const [material, meshes] of batches) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((o) => {
      const geometry = o.geometry;
      // Rounded boxes are unindexed; merging needs every part indexed alike.
      if (!geometry.index)
        geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i));
      o.updateMatrix();
      // Grain was projected in the part's own coordinates and stays put.
      return geometry.applyMatrix4(o.matrix);
    });
    const merged = new THREE.Mesh(mergeGeometries(parts), material);
    merged.castShadow = merged.receiveShadow = true;
    g.remove(...meshes);
    g.add(merged);
    for (const part of parts) part.dispose();
  }
}

// Silver mask and traces on a small breakout board. The underside and
// edges are separate solids so the copper layers survive a low camera angle.
function board(g: THREE.Object3D, p: Palette) {
  const green = plastic(0x08605b, 0.31);
  const core = plastic(0x17413b);
  block(g, p.black, 0, -0.146, 0, 1.15, 0.106, 1.15, 0.05);
  block(g, p.steel, 0, -0.103, 0, 1.16, 0.018, 1.16, 0.008);
  block(g, core, 0, -0.056, 0, 1.17, 0.081, 1.17, 0.017);
  for (const y of [-0.084, -0.026]) block(g, p.copper, 0, y, 0, 1.172, 0.006, 1.172, 0.003);
  block(g, green, 0, -0.012, 0, 1.17, 0.024, 1.17, 0.011);
  const art = document.createElement("canvas");
  art.width = art.height = 1024;
  const ctx = art.getContext("2d")!;
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#bce9d5";
  ctx.beginPath();
  ctx.roundRect(146, 146, 732, 732, 43);
  ctx.stroke();
  ctx.strokeStyle = "#59b9a875";
  ctx.lineWidth = 5;
  for (let i = 0; i < 5; i++) {
    const x = 43 + i * 18;
    for (let n = 0; n < 4; n++) {
      ctx.beginPath();
      ctx.moveTo(x, 135);
      ctx.lineTo(x, 300);
      ctx.lineTo(x + 115, 415);
      ctx.lineTo(425, 415);
      ctx.stroke();
      ctx.translate(1024, 0);
      ctx.rotate(Math.PI / 2);
    }
  }
  ctx.fillStyle = "#edead5";
  ctx.font = "bold 44px monospace";
  ctx.fillText("K E R N", 280, 963);
  ctx.fillStyle = "#ff5c21";
  for (let i = 0; i < 3; i++) {
    const x = 170 + i * 31;
    ctx.beginPath();
    ctx.moveTo(x, 963);
    ctx.lineTo(x + 20, 922);
    ctx.lineTo(x + 41, 922);
    ctx.lineTo(x + 21, 963);
    ctx.fill();
  }
  const print = new THREE.CanvasTexture(art);
  print.colorSpace = THREE.SRGBColorSpace;
  print.anisotropy = 8;
  const silk = mesh(
    g,
    new THREE.PlaneGeometry(1.17, 1.17),
    new THREE.MeshStandardMaterial({ map: print, transparent: true, depthWrite: false }),
    0,
    0.001,
    0,
  );
  silk.rotation.x = -Math.PI / 2;
  silk.castShadow = false;
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      const x = s * 0.48,
        z = t * 0.48;
      cylinder(g, p.black, x, 0.004, z, 0.071, 0.008);
      rim(g, p.gold, x, 0.009, z, 0.062, 0.007);
      cylinder(g, p.steel, x, 0.014, z, 0.049, 0.017);
      rim(g, p.steel, x, 0.021, z, 0.043, 0.005);
      cylinder(g, p.black, x, 0.023, z, 0.024, 0.002, 6);
      cylinder(g, p.nylon, x, 0.024, z, 0.016, 0.002, 6);
    }
    for (let i = -2; i <= 2; i++) {
      const z = i * 0.078;
      cylinder(g, p.gold, s * 0.503, 0.003, z, 0.018, 0.006);
      cylinder(g, p.black, s * 0.503, 0.006, z, 0.01, 0.003);
    }
    for (let i = 0; i < 4; i++) {
      block(g, p.gold, s * (0.061 + 0.11 * i), 0.003, -0.517, 0.072, 0.006, 0.107, 0.003);
    }
    for (let i = 0; i < 3; i++) {
      const z = s * (0.25 + i * 0.06);
      block(g, p.black, s * 0.481, 0.022, z, 0.081, 0.036, 0.038);
      for (const dx of [-0.035, 0.035]) block(g, p.steel, s * 0.481 + dx, 0.023, z, 0.017, 0.041, 0.039);
    }
  }
  for (const [x, z, r] of [
    [-0.25, 0.048, 0.036],
    [-0.158, 0.048, 0.036],
    [0, 0, 0.099],
    [0.25, 0, 0.042],
  ]) {
    cylinder(g, p.gold, x, 0.003, z, r, 0.006);
    cylinder(g, p.black, x, 0.007, z, r * 0.7, 0.004);
  }
  // Take the two switch pins to the test pads. Show continuity on the copper
  // before the debounced indicator comes on at the front of the board.
  const trace = metal(0x549580, 0.46);
  trace.emissive.set(0xff740a);
  trace.emissiveIntensity = 0;
  function path(points: [number, number][]) {
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1],
        [u, v] = points[i];
      block(
        g,
        trace,
        (x + u) / 2,
        0.003,
        (z + v) / 2,
        Math.hypot(u - x, v - z) + 0.005,
        0.002,
        0.012,
        0.001,
      ).rotation.y = -Math.atan2(v - z, u - x);
    }
  }
  path([
    [-0.25, 0.048],
    [-0.25, -0.103],
    [-0.303, -0.156],
    [-0.503, -0.156],
  ]);
  path([
    [-0.158, 0.048],
    [-0.158, 0.343],
    [-0.071, 0.43],
    [0.192, 0.43],
    [0.245, 0.483],
  ]);
  const led = new THREE.MeshStandardMaterial({ color: 0xea883e, emissive: 0xff9426, emissiveIntensity: 0 });
  block(g, p.black, 0.314, 0.016, 0.483, 0.147, 0.028, 0.074);
  block(g, p.pearl, 0.314, 0.033, 0.483, 0.125, 0.02, 0.062);
  block(g, led, 0.314, 0.045, 0.483, 0.091, 0.012, 0.042);
  return { led, trace };
}

function housing(base: THREE.Object3D, cover: THREE.Object3D, p: Palette) {
  block(base, p.black, 0, 0.065, 0, 0.711, 0.074, 0.707, 0.026);
  block(base, p.nylon, 0, 0.102, 0, 0.699, 0.027, 0.695, 0.012);
  block(base, p.black, 0, 0.195, -0.315, 0.706, 0.221, 0.081, 0.016);
  block(base, p.nylon, 0, 0.279, -0.314, 0.802, 0.061, 0.17, 0.019);
  cylinder(base, p.nylon, 0, 0.015, 0, 0.069, 0.096);
  cylinder(base, p.black, 0, 0.122, 0, 0.142, 0.021);
  rim(base, p.steel, 0, 0.131, 0, 0.122, 0.009);
  cylinder(base, p.nylon, 0, 0.18, 0, 0.063, 0.109);
  cylinder(base, p.black, 0, 0.237, 0, 0.048, 0.014);
  for (const s of [-1, 1]) {
    block(base, p.black, s * 0.321, 0.183, 0, 0.076, 0.212, 0.707, 0.018);
    block(base, p.nylon, s * 0.341, 0.279, 0, 0.128, 0.061, 0.798, 0.015);
    block(base, p.black, s * 0.364, 0.212, 0, 0.057, 0.089, 0.224, 0.013);
    block(base, p.nylon, s * 0.369, 0.218, 0, 0.068, 0.04, 0.14);
    block(base, p.grey, s * 0.265, 0.189, -0.144, 0.041, 0.15, 0.13, 0.01);
    // Two exposed cut faces at the front of the lower housing.
    block(base, p.grey, s * 0.321, 0.184, 0.353, 0.068, 0.146, 0.006, 0.003);
    block(base, p.nylon, s * 0.287, 0.131, 0.253, 0.061, 0.054, 0.169, 0.011);
    block(cover, p.pearl, s * 0.339, 0.345, 0, 0.111, 0.075, 0.711, 0.021);
    block(cover, p.pearl, s * 0.292, 0.418, -0.016, 0.087, 0.164, 0.595, 0.018).rotation.z = s * 0.24;
    block(cover, p.pearl, s * 0.227, 0.505, -0.016, 0.124, 0.062, 0.498, 0.017);
    block(cover, p.porcelain, s * 0.329, 0.348, 0.354, 0.085, 0.043, 0.009, 0.004);
    // Moulded locking tabs turn down over the seam.
    for (const z of [-0.212, 0.212]) {
      block(cover, p.pearl, s * 0.39, 0.292, z, 0.044, 0.159, 0.079, 0.011);
      block(cover, p.nylon, s * 0.41, 0.257, z, 0.021, 0.051, 0.056);
      block(cover, p.porcelain, s * 0.414, 0.292, z, 0.011, 0.014, 0.055);
    }
    block(cover, p.black, s * 0.293, 0.365, 0, 0.25, 0.033, 0.128, 0.009);
    block(cover, p.nylon, s * 0.385, 0.395, 0, 0.047, 0.044, 0.182, 0.009);
    block(cover, p.pearl, s * 0.143, 0.495, -0.04, 0.061, 0.093, 0.233, 0.015);
  }
  block(cover, p.pearl, 0, 0.37, -0.301, 0.633, 0.124, 0.101, 0.016);
  block(cover, p.pearl, 0, 0.463, -0.246, 0.58, 0.122, 0.126, 0.012).rotation.x = 0.39;
  block(cover, p.pearl, 0, 0.505, -0.183, 0.485, 0.062, 0.1, 0.013);
  block(cover, p.black, 0, 0.537, -0.155, 0.347, 0.022, 0.071);
  block(cover, p.gold, 0, 0.54, -0.208, 0.19, 0.012, 0.033);
}

function internals(base: THREE.Object3D, stem: THREE.Object3D, p: Palette) {
  // The travelling plunger rides on the return spring. A fixed pin in the
  // lower well and a second pin on the slider keep the coil centred.
  block(stem, p.orange, 0, 0.437, 0, 0.251, 0.086, 0.238, 0.015);
  block(stem, p.orange, 0, 0.517, 0, 0.213, 0.174, 0.209, 0.013);
  cylinder(stem, p.orange, 0, 0.373, 0, 0.076, 0.058);
  block(stem, p.orange, 0, 0.646, 0, 0.224, 0.119, 0.067, 0.009);
  for (const s of [-1, 1]) {
    block(stem, p.orange, 0, 0.646, s * 0.071, 0.068, 0.119, 0.079, 0.008);
    block(stem, p.orange, s * 0.14, 0.428, 0.02, 0.039, 0.083, 0.167, 0.008);
    block(stem, p.orange, s * 0.134, 0.382, 0.004, 0.037, 0.081, 0.068, 0.008);
  }
  block(stem, p.orange, -0.168, 0.371, 0.048, 0.044, 0.109, 0.081, 0.007).rotation.z = 0.28;
  // Stationary and moving copper leaves, with rounded precious-metal points.
  for (const x of [-0.25, -0.158]) {
    block(base, p.copper, x, 0.031, 0.048, 0.023, 0.24, 0.069);
    block(base, p.gold, x, -0.061, 0.048, 0.022, 0.091, 0.05);
  }
  block(base, p.copper, -0.25, 0.214, 0.048, 0.022, 0.212, 0.115);
  const leaf = group(base, "Moving contact");
  leaf.position.set(-0.158, 0.108, 0.048);
  block(leaf, p.copper, 0, 0.095, 0, 0.016, 0.202, 0.089);
  block(leaf, p.gold, -0.017, 0.196, 0, 0.058, 0.018, 0.089).rotation.z = 0.39;
  const contacts = p.gold.clone();
  contacts.emissive.set(0xff770c);
  for (const [g, x, y, z] of [
    [base, -0.229, 0.254, 0.048],
    [leaf, -0.016, 0.146, 0],
  ] as const) {
    cylinder(g, contacts, x, y, z, 0.03, 0.021).rotation.z = Math.PI / 2;
  }
  const bottom = 0.139,
    span = 0.249;
  class Helix extends THREE.Curve<THREE.Vector3> {
    getPoint(t: number, point = new THREE.Vector3()) {
      const a = tau * (6.5 * t - 0.25);
      return point.set(0.101 * Math.cos(a), span * t, 0.101 * Math.sin(a));
    }
  }
  const tube = new THREE.TubeGeometry(new Helix(), 312, 0.0082, 12, false);
  const spring = mesh(base, tube, p.wire, 0, bottom, 0);
  const position = tube.attributes.position as THREE.BufferAttribute,
    uv = tube.attributes.uv;
  const original = position.array.slice();
  position.setUsage(THREE.DynamicDrawUsage);
  spring.frustumCulled = false;
  nodeData(spring).moves = true;
  batch(leaf);
  return (press: number, release: number, closed: boolean, wobble: number) => {
    contacts.emissiveIntensity = closed ? 0.86 : 0;
    leaf.rotation.z = closed ? 0.235 : 0.177 * smooth(press, 0.32, 0.61);
    spring.position.y = bottom + release * 0.26;
    spring.rotation.y = wobble * 0.125;
    spring.rotation.z = wobble * 0.022;
    // Move the centre of each winding, keeping the wire gauge constant.
    for (let i = 0; i < position.count; i++)
      position.setY(i, original[3 * i + 1] + uv.getX(i) * (0.12 * release - 0.132 * press));
    position.needsUpdate = true;
    tube.computeBoundingSphere();
  };
}

export function createInspection(shadow: Shadow, play: Sound, copyCap: (key: Key) => THREE.Object3D) {
  const root = new THREE.Group();
  root.name = "Kern   Switch section";
  const pcb = group(root, "Switch tester"),
    base = group(root, "Lower housing");
  const cover = group(root, "Upper housing"),
    stem = group(root, "Cross stem");
  const p = {
    black: plastic(0x192129),
    nylon: plastic(0x35414b),
    grey: plastic(0x62707a),
    pearl: plastic(0xe4e1d3),
    porcelain: plastic(0xfffcf4),
    orange: plastic(0xff5007, 0.28),
    gold: metal(0xffc465),
    steel: metal(0xd0d5da),
    copper: metal(0xe28749, 0.28),
    wire: new THREE.MeshStandardMaterial({ color: 0xffca74, metalness: 0.86, roughness: 0.19 }),
  };
  const { led, trace } = board(pcb, p);
  const lamp = new THREE.PointLight(0xff843b, 0, 1.24);
  lamp.position.set(0.314, 0.106, 0.483);
  pcb.add(lamp);
  housing(base, cover, p);
  const inside = new THREE.PointLight(0xff8238, 0, 0.84);
  inside.position.set(0.085, 0.254, -0.16);
  base.add(inside);
  const leak = new THREE.MeshStandardMaterial({ color: 0x28251e, emissive: 0xff6413 });
  for (const s of [-1, 1]) {
    block(base, leak, s * 0.383, 0.31, 0, 0.018, 0.009, 0.63, 0.003);
    block(base, leak, s * 0.258, 0.154, -0.219, 0.02, 0.026, 0.13, 0.005);
  }
  const compress = internals(base, stem, p);
  for (const g of [pcb, base, cover, stem]) batch(g);
  const shade = shadow(1.16, 1.16);
  shade.position.y = -0.203;
  root.add(shade);
  const occlusion = shadow(0.71, 0.71);
  occlusion.position.y = 0.002;
  pcb.add(occlusion);
  let cap!: THREE.Object3D, key!: Key, sensor!: ReturnType<typeof contactSensor>;
  let amount = -1,
    depth = -1,
    moving = false,
    landed = false,
    returning = false;
  const caps = new Map<Key, THREE.Object3D>();
  function choose(next: Key) {
    if (key === next) return;
    if (cap) root.remove(cap);
    key = next;
    if (!caps.has(key)) caps.set(key, copyCap(key));
    cap = caps.get(key)!;
    root.add(cap);
    depth = -1;
    sensor = contactSensor();
    landed = returning = false;
  }
  const lifts = (a: number) => [
    0.46 * smooth(a, 0.65, 1),
    smooth(a, 0.43, 0.92),
    0.55 * smooth(a, 0, 0.33) + 0.83 * smooth(a, 0.33, 0.91),
  ];
  function height(a: number) {
    const [foot, release, top] = lifts(a);
    return foot + release * 0.55 + top;
  }
  function update(a: number, now: number, reduced: boolean, night: boolean) {
    // After a partial stroke, let the spring return from the actual
    // displacement instead of first snapping to the bottom of its travel.
    const elapsed = now - key.until;
    let travel = key.depth;
    if (reduced) travel = Number(!!key.held || elapsed < 0) * (key.pressure ?? 1);
    else if (key.pressure != null) travel = key.pressure * (key.held ? 1 : 1 - smooth(elapsed, 0, 56));
    // Let a deliberately held, bottomed-out stem rebound in slow motion.
    // Light taps and partial strokes retain their short return.
    moving =
      !reduced &&
      !key.held &&
      key.until - key.since > 160 &&
      (key.pressure ?? 1) > 0.96 &&
      elapsed >= 0 &&
      elapsed < 365;
    let wobble = 0;
    if (moving) {
      const t = elapsed / 365;
      wobble = Math.sin(6 * Math.PI * t) * Math.sin(Math.PI * t) * (1 - t);
      travel =
        (key.pressure ?? 1) * (1 - smooth(t, 0, 0.46)) -
        0.091 * Math.sin(4 * Math.PI * (t - 0.35)) * smooth(t, 0.35, 0.47) * (1 - smooth(t, 0.47, 1));
    }
    const { closed, registered, snapped, pending } = sensor.sample(travel, now, reduced);
    if (snapped) play.snap(closed);
    if (travel >= 0.97 && !landed) {
      play(key);
      landed = returning = true;
    }
    if (travel < 0.84) landed = false;
    if (travel <= 0.025 && returning) {
      play(key, true);
      returning = false;
    }
    lamp.intensity = night ? 0.012 + 0.18 * Number(registered) : 0.071 * Number(registered);
    led.emissiveIntensity = 0.03 + Number(registered) * 5.2;
    trace.emissiveIntensity = closed ? 1.3 : 0;
    inside.intensity = night ? 0.081 + 0.05 * Number(closed) : 0;
    leak.emissiveIntensity = night ? 1.24 + 0.52 * Number(closed) : 0;
    if (pending || (!reduced && !key.held && key.pressure != null && elapsed < 56)) moving = true;
    if (depth === travel && a === amount) return false;
    amount = a;
    depth = travel;
    const [foot, release, top] = lifts(a);
    base.position.y = foot;
    occlusion.material.opacity = 1 - smooth(foot, 0, 0.24);
    stem.position.y = foot + release * 0.55 - depth * 0.132;
    cover.position.y = foot + release * 0.55 + 0.71 * smooth(a, 0.33, 0.91);
    // Align the Chalk socket with the exposed stem in the section.
    cap.position.set(0, stem.position.y + top + 0.7055 - key.stemTop, 0);
    compress(depth, release, closed, wobble);
    return true;
  }
  return {
    root,
    shade,
    choose,
    height,
    update,
    get depth() {
      return depth;
    },
    get moving() {
      return moving;
    },
    get cap() {
      return cap;
    },
    stem,
    base,
    get key() {
      return key;
    },
    get width() {
      return key.width;
    },
  };
}
