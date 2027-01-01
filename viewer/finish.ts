import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { palettes, type Finish } from "./palettes.ts";
import { nodeData, type Part } from "./types.ts";

// Generate one tile per finish. A tile spans a key pitch, so the grain
// keeps its physical size on the long thumb bars and in the inspection view.
type Grain = "plastic" | "metal";
function swatch(kind: Grain) {
  const size = 256,
    count = size * size;
  const heights = new Float32Array(count);
  let seed = 62;
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  const brushed = kind === "metal";
  for (let y = 0; y < size; y++) {
    const line = noise();
    let streak = noise();
    for (let x = 0; x < size; x++) {
      streak = 0.93 * streak + 0.07 * noise();
      const a = (2 * Math.PI * 15 * x) / size,
        b = (2 * Math.PI * 10 * y) / size;
      const mould = 0.084 * Math.sin(0.2 * a) * Math.cos(0.3 * b) + 0.053 * Math.sin(0.4 * a + 0.1 * b);
      heights[y * size + x] = brushed
        ? 0.68 * line + streak + 0.12 * noise() + 0.052 * Math.sin(2.3 * b)
        : noise() + mould;
    }
  }
  const normals = new Uint8ClampedArray(count * 4),
    surface = new Uint8ClampedArray(count * 4);
  const rough = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    const j = i * 4,
      h = heights[i];
    normals[j] = 128 + 117 * (h - heights[i % size === size - 1 ? i - size + 1 : i + 1]);
    normals[j + 1] = THREE.MathUtils.clamp(128 + 117 * (h - heights[(i + size) % count]), 0, 255);
    normals[j + 2] = normals[j + 3] = 255;
    surface[j] = surface[j + 1] = surface[j + 2] = brushed ? 231 + 38 * h : 246 + 17 * h;
    surface[j + 3] = 255;
    rough[j + 1] = brushed ? 228 + 62 * h : 239 + 31 * h;
    rough[j + 3] = 255;
  }
  function tile(data: Uint8ClampedArray<ArrayBuffer>) {
    const map = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.generateMipmaps = true;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
  }
  return { normalMap: tile(normals), map: tile(surface), roughnessMap: tile(rough) };
}

const samples = new Map<Grain, ReturnType<typeof swatch>>();
export function finish<M extends THREE.MeshStandardMaterial>(material: M, kind: Grain, strength: number) {
  if (!samples.has(kind)) samples.set(kind, swatch(kind));
  Object.assign(material, samples.get(kind));
  material.normalScale.setScalar(strength);
  return material;
}

// Two studio strips reflected in brushed gold. The highlights follow the
// bevels as the viewer turns the keyboard or lifts an individual cap.
export function gold(original: THREE.MeshStandardMaterial, cap: boolean) {
  const m = finish(original.clone(), "metal", cap ? 0.105 : 0.18);
  m.metalness = cap ? 0.74 : 0.91;
  m.roughness = cap ? 0.33 : 0.275;
  m.envMapIntensity = cap ? 1.32 : 1.59;
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      vec3 pointInRoom=(inverse(viewMatrix)*vec4(-vViewPosition,1.)).xyz;
      vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
      float u=pointInRoom.x-.53*pointInRoom.z+9.*(ray.x-.35*(ray.z+.5));
      float soft=exp(-pow(abs((u+5.4)*.36),2.));
      float strip=exp(-pow(abs((u-6.1)*.52),2.));
      float broad=ray.y>0. ? (.57*soft+.45*strip)*ray.y : 0.;
      outgoingLight*=.92+.84*broad;
      outgoingLight+=broad*vec3(.23,.135,.045)*saturate(outgoingLight.g*3.);
      #include <opaque_fragment>`,
    );
  };
  return m;
}

// The generated solid parts have no UVs. Oblique local projections also
// cover the vertical faces and follow each part as it moves.
export function projectGrain(geometry: THREE.BufferGeometry, metal = false) {
  const p = geometry.attributes.position;
  const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    uv.setXY(i, x + (metal ? 0.68 * z : 0.45 * z + 0.74 * y), z - (metal ? 1 : 0.69) * y);
  }
  geometry.setAttribute("uv", uv);
}

export function dress(mesh: Part) {
  const { material: m, geometry: g } = mesh;
  const metal = /^(Aluminium|Titanium|Brass|ENIG)/.test(m.name);
  if (!metal && !/^(PBT|ABS)/.test(m.name)) return;
  if (!m.map) {
    finish(m, metal ? "metal" : "plastic", metal ? 0.29 : 0.17);
    if (m.name.startsWith("PBT")) m.roughness = 0.47;
  }
  if (!g.attributes.uv) projectGrain(g, metal);
}

// Ribs, circular ejector marks and a small cross socket in the hollow cap.
// Share a single draw geometry per width, including in the macro copy.
const undersides = new Map<number, THREE.BufferGeometry>();
export function moulding(cap: THREE.Object3D, width: number, material: THREE.Material) {
  const w = Math.round((width + 0.117) * 4) / 4;
  if (!undersides.has(w)) {
    const parts: THREE.BufferGeometry[] = [];
    function add(g: THREE.BufferGeometry, x: number, y: number, z: number, shade: number) {
      g.translate(x, y, z);
      const color = new Float32Array(g.attributes.position.count * 3).fill(shade);
      g.setAttribute("color", new THREE.BufferAttribute(color, 3));
      parts.push(g);
    }
    const rib = (x: number, z: number, a: number, b: number) =>
      add(new THREE.BoxGeometry(a, 0.056, b), x, 0.93, z, 0.81);
    const distance = w > 3 ? 1.125 : w >= 2 ? 0.625 : 0;
    for (const x of distance ? [-distance, 0, distance] : [0]) {
      for (const sign of [-1, 1]) {
        rib(x, 0.239 * sign, 0.022, 0.194);
        rib(x + sign * 0.24, 0, 0.191, 0.022);
        for (const other of [-1, 1])
          add(new THREE.BoxGeometry(0.083, 0.05, 0.083), x + sign * 0.077, 0.916, other * 0.077, 0.69);
      }
    }
    for (const sign of [-1, 1]) {
      if (w > 1.3) rib(0, sign * 0.212, w - 0.35, 0.018);
      const ring = new THREE.TorusGeometry(0.042, 0.004, 6, 24).rotateX(Math.PI / 2);
      add(ring, sign * (w / 2 - 0.258), 0.953, 0.257, 0.73);
      add(new THREE.CylinderGeometry(0.038, 0.038, 0.007, 24), sign * (w / 2 - 0.258), 0.953, 0.257, 0.62);
    }
    for (let i = -1; i <= 1; i++)
      add(new THREE.BoxGeometry(0.022, 0.012, 0.084).rotateY(-0.38), -0.228 + 0.04 * i, 0.951, -0.235, 0.66);
    const geo = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    projectGrain(geo);
    undersides.set(w, geo);
  }
  const inside = new THREE.Mesh(undersides.get(w), material);
  inside.name = "Moulding";
  inside.receiveShadow = true;
  cap.add(inside);
}

// Laser marks on the actual bottom of each tray. Viewed from beneath,
// +Z points up on the printed face. The small signature reads Kern.
export function engrave(housing: THREE.Object3D) {
  const left = nodeData(housing).side === "L";
  const art = document.createElement("canvas");
  art.width = 1536;
  art.height = 768;
  const c = art.getContext("2d")!;
  c.fillStyle = c.strokeStyle = "#fff";
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(120, 156, 1296, 456, 32);
  c.stroke();
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    const x = 208 + 49 * i;
    c.moveTo(x, 333);
    c.lineTo(x + 42, 236);
    c.lineTo(x + 77, 236);
    c.lineTo(x + 35, 333);
    c.fill();
  }
  c.font = "bold 80px sans-serif";
  c.fillText("K E R N", 438, 317);
  c.font = "bold 38px monospace";
  c.fillText(`S/N   KERN–00062–${left ? "L" : "R"}`, 213, 546);
  c.lineWidth = 6;
  c.lineCap = c.lineJoin = "round";
  c.stroke(
    new Path2D(
      "M1073 438 Q1087 386 1124 381 Q1142 378 1084 510 M1191 372 Q1146 429 1099 456 Q1128 449 1161 503 " +
        "M1141 478 C1205 449 1172 429 1154 470 Q1143 509 1197 456 L1217 430 L1199 481 Q1235 431 1251 440 " +
        "M1243 461 L1261 433 L1244 476 Q1310 402 1280 459 Q1270 484 1328 437 M1080 546 Q1205 511 1321 518",
    ),
  );
  for (let i = 0; i < 35; i++)
    c.fillRect(1148 + (i % 7) * 24, 223 + Math.floor(i / 7) * 24, 13, (i * 17) % 11 < 4 ? 3 : 14);
  const map = new THREE.CanvasTexture(art);
  map.anisotropy = 8;
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(4.18, 2.09),
    new THREE.MeshStandardMaterial({
      map,
      color: 0x545754,
      roughness: 0.48,
      transparent: true,
      depthWrite: false,
      opacity: 0.94,
      bumpMap: map,
      bumpScale: -0.0015,
    }),
  );
  label.rotation.x = Math.PI / 2;
  label.position.y = 0.06;
  housing.add(label);
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.092, 0.092, 0.008, 32),
        new THREE.MeshStandardMaterial({ color: 0x8995a0, metalness: 0.88, roughness: 0.29 }),
      );
      bolt.position.set(s * (left ? 3.42 : 3.92), 0.061, t * 1.41);
      const hex = new THREE.Mesh(
        new THREE.CylinderGeometry(0.043, 0.043, 0.005, 6),
        new THREE.MeshStandardMaterial({ color: 0x101419 }),
      );
      hex.position.y = -0.005;
      bolt.add(hex);
      housing.add(bolt);
    }
  function stamp(code: Finish) {
    const { stamp: title, mark } = palettes[code];
    c.clearRect(210, 378, 750, 62);
    c.font = "34px monospace";
    c.fillText(`SPLIT  ${left ? "L" : "R"}   /   ${title}`, 213, 425);
    label.material.color.set(mark ?? 0x545754);
    label.renderOrder = code === "G3" ? 5 : 0;
    map.needsUpdate = true;
  }
  stamp("CHALK");
  return stamp;
}
