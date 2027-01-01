import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { isPart, type Key } from "./types.ts";

// Coordinates follow the copper, diode, pins and south-facing LED in
// scene/kern.js. The highlighted route is a schematic of a matrix read.
// It turns on as one conductor; there is no travelling pulse.
function conductor(key: Key) {
  const { x, z } = key.home;
  const left = key.side === "L",
    sign = left ? 1 : -1;
  const edge = left ? 3.625 : 4.125;
  const chip = sign * (edge - (left ? 0.3 : 0.299));
  const lane = sign * (edge + 0.005);
  const pin = chip + z * 0.049,
    end = -sign + (z <= -sign ? -0.24 : 0.24);
  const parts: THREE.BufferGeometry[] = [];
  function line(a: number, b: number, c: number, d: number, y = 0.529) {
    const segment = new THREE.PlaneGeometry(Math.hypot(c - a, d - b) + 0.02, 0.034);
    segment.rotateX(-Math.PI / 2).rotateY(-Math.atan2(d - b, c - a));
    parts.push(segment.translate((a + c) / 2, y, (b + d) / 2));
  }
  for (const [u, v] of [
    [-0.2, -0.112],
    [0.156, -0.237],
  ]) {
    parts.push(new THREE.RingGeometry(0.028, 0.062, 24).rotateX(-Math.PI / 2).translate(x + u, 0.533, z + v));
  }
  line(x - 0.2, z - 0.112, x - 0.2, z - 0.296);
  line(x - 0.361, z - 0.296, x - 0.361, z - 0.374);
  line(x - 0.361, z - 0.374, x - 0.294, z - 0.441);
  line(x - 0.294, z - 0.441, lane, z - 0.441);
  const bend = end + Math.sign(end + sign) * 0.111;
  line(lane, z - 0.441, lane, bend);
  line(lane, bend, pin, bend);
  line(pin, bend, pin, end);
  for (const u of [-0.361, -0.199])
    parts.push(new THREE.PlaneGeometry(0.04, 0.07).rotateX(-Math.PI / 2).translate(x + u, 0.554, z - 0.296));
  parts.push(new THREE.PlaneGeometry(0.035, 0.101).rotateX(-Math.PI / 2).translate(pin, 0.555, end));
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function overlay(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  color: number,
  map: THREE.Texture | null = null,
  order = 0,
) {
  const m = new THREE.MeshBasicMaterial({
    color,
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const o = new THREE.Mesh(geometry, m);
  o.renderOrder = order;
  o.visible = false;
  parent.add(o);
  return (value: number) => {
    o.visible = value > 0;
    m.opacity = value;
  };
}

export function circuit(board: THREE.Object3D, switches: THREE.Object3D, key: Key, texture: THREE.Texture) {
  const { x, z } = key.home;
  const plane = (w: number, h: number, y: number, d: number) =>
    new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).translate(x, y, z + d);
  const trace = overlay(board, conductor(key), 0xffa832, null, 1);
  const led = overlay(board, plane(0.159, 0.102, 0.557, 0.252), 0xfff9cd, null, 2);
  const pool = overlay(board, plane(1.34, 1.34, 0.565, 0.252), 0xff5809, texture);
  const bloom = overlay(board, plane(0.62, 0.62, 0.571, 0.252), 0xffce52, texture);
  const leak = overlay(switches, plane(key.width + 0.62, 1.5, 0.733, 0.12), 0xff680d, texture);
  return (night: boolean, fit: number) => {
    trace(key.pads * 0.98);
    led(Math.min(1, 1.6 * key.light));
    pool(key.light * (night ? 0.97 : 0.77));
    bloom(key.light * 0.91);
    leak(key.light * fit * (night ? 0.93 : 0.58));
  };
}

// The plate is a continuous piece. Cache each key's small patch of vertices,
// including both sides of the bevel. Shared edges receive the same deflection.
// Overlapping fingers use the deepest load, so a chord can't fold the plate.
export function plateFlex(plate: THREE.Object3D, keys: Key[]) {
  const surfaces: {
    pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    rest: Float32Array;
    colors: THREE.BufferAttribute;
    patches: { key: Key; points: { i: number; edge: boolean; weight: number }[] }[];
  }[] = [];
  plate.traverse((o) => {
    if (!isPart(o) || !/^(Titanium|Aluminium|ABS)/.test(o.material.name)) return;
    const grid = o.material.name.startsWith("ABS");
    const g = o.geometry,
      pos = g.attributes.position;
    // The exported GLB interleaves position and normal attributes.
    const rest = Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i));
    const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3);
    g.setAttribute("color", colors);
    o.material = o.material.clone();
    o.material.vertexColors = true;
    const patches = keys.map((key) => {
      const points: { i: number; edge: boolean; weight: number }[] = [];
      for (let i = 0; i < pos.count; i++) {
        const x = Math.abs(pos.getX(i) - key.home.x),
          z = Math.abs(pos.getZ(i) - key.home.z);
        const r = Math.hypot(x, z);
        if (r > 1.47) continue;
        const lip = Math.max(x, z);
        const edge = grid ? lip > 0.412 && lip < 0.49 : lip > 0.36 && lip < 0.39;
        points.push({ i, edge, weight: 1 - THREE.MathUtils.smoothstep(r, 0.55, 1.47) });
      }
      return { key, points };
    });
    surfaces.push({ pos, rest, colors, patches });
  });
  let loaded = false;
  return (exposed: number, reduced: boolean) => {
    const active = exposed > 0 && keys.some((k) => k.force > 0 || (reduced && k.contact));
    if (!active && !loaded) return;
    for (const { pos, rest, colors, patches } of surfaces) {
      for (let i = 0; i < pos.count; i++) pos.setY(i, rest[i]);
      colors.array.fill(1);
      for (const { key, points } of patches) {
        const load = (reduced ? Number(key.contact) : key.force) * exposed;
        if (!load) continue;
        for (const { i, edge, weight } of points) {
          if (!reduced) pos.setY(i, Math.min(pos.getY(i), rest[i] - 0.046 * load * weight));
          if (edge) colors.setXYZ(i, 1 + 8 * load, 1 - 0.6 * load, 1 - 0.96 * load);
        }
      }
      pos.needsUpdate = colors.needsUpdate = true;
    }
    loaded = active;
  };
}
