import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { engrave, gold } from "./finish.ts";
import { bondi, jacket, scattering } from "./bondi.ts";
import { capColours, palettes, type Finish } from "./palettes.ts";
import { isPart, materialData, nodeData, type Key, type Part } from "./types.ts";

type Change = (code: Finish) => void;
type Variant = "bondi" | "clear" | "gold" | "plastic";

// Keep the studio lighting and mould grain, with polished edges and a
// frost on the writing surface. The two sides of each wall catch light
// separately, especially when looking through an empty cap from below.
function resin(original: THREE.MeshStandardMaterial) {
  const cap = original.name.startsWith("PBT");
  const orange = original.name.endsWith("Vermilion");
  const smoke = original.name.endsWith("Pebble");
  const plate = original.name.startsWith("Titanium");
  const m = original.clone();
  m.transparent = true;
  materialData(m).solid = true;
  m.depthWrite = false;
  m.forceSinglePass = true;
  m.metalness = 0;
  m.roughness = cap ? 0.17 : 0.14;
  m.normalScale.setScalar(0.05);
  m.opacity = plate ? 0.09 : cap ? 0.19 : 0.23;
  m.color.set(orange ? 0xff5005 : smoke ? 0x81b3c9 : cap ? 0xe1f6fc : 0x8ac9d9);
  if (cap) materialData(m).base = m.color.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.frost = { value: orange ? 0.62 : cap ? 0.42 : 0 };
    // The top is at 1.06 pitches. The socket and internal ribs are at
    // .891–.957; tone those down so the stem shows through the moulding.
    shader.vertexShader =
      "varying vec3 section;\n" +
      shader.vertexShader.replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        section = vec3(position.y,normal.y,step(.88,position.y)-step(.96,position.y));`,
      );
    shader.fragmentShader =
      "varying vec3 section;\nuniform float frost;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
        float edge = pow(1.0-saturate(dot(normal,geometryViewDir)),3.0);
        float reflection = max(max(totalSpecular.r,totalSpecular.g),totalSpecular.b);
        float face = abs(section.y);
        float bevel = 4.0*face*(1.0-face);
        float surface = opacity + frost*smoothstep(1.04,1.06,section.x)*max(section.y,0.0);
        diffuseColor.a = saturate(surface + .65*edge + .61*bevel + .63*reflection + totalEmissiveRadiance.r);
        if(!gl_FrontFacing) diffuseColor.a *= .52;
        if(frost>0.0) diffuseColor.a *= 1.0-.54*section.z;
        outgoingLight = totalDiffuse * mix(vec3(.055,.16,.22),vec3(1.),face*face)
                      + 2.6*totalSpecular + totalEmissiveRadiance
                      + vec3(.5,.8,1.)*(edge*.42 + bevel*.74);
        #include <opaque_fragment>`,
      );
  };
  return m;
}

// A clear damping sheet lets the brass show through from below. The feet
// and the narrow strips along the edges share its mesh but stay black.
function damper(original: THREE.MeshStandardMaterial) {
  const m = original.clone();
  m.transparent = true;
  materialData(m).solid = true;
  m.side = THREE.FrontSide;
  m.depthWrite = false;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying float sheet;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        sheet = step(.19,position.y)*(1.0-step(2.4,abs(position.z)));`,
      );
    shader.fragmentShader =
      "varying float sheet;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `diffuseColor.a = 1.0-.84*sheet;
        #include <opaque_fragment>`,
      );
  };
  return m;
}

// The opaque case used to hide the short run between the plug and the
// board-mounted USB socket. The plug stays with the tray as the PCB lifts.
function connector(plug: THREE.Object3D) {
  const root = new THREE.Group();
  root.position.copy(plug.position);
  plug.parent!.add(root);
  function block(w: number, h: number, d: number, y: number, z: number, color: number, metalness = 0) {
    const piece = new THREE.Mesh(
      new RoundedBoxGeometry(w, h, d, 2, 0.024),
      new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.27 }),
    );
    piece.position.set(0, y, z);
    root.add(piece);
  }
  block(0.44, 0.283, 0.15, -0.045, 0.066, 0x24363c);
  block(0.37, 0.154, 0.2, -0.12, 0.166, 0xb7c7cf, 0.73);
  block(0.31, 0.091, 0.11, -0.14, 0.304, 0x526066, 0.55);
  return root;
}

const translucent = (code: Finish) => code === "CLEAR" || code === "G3";

export function createEditions(groups: THREE.Object3D[], keys: Key[]) {
  const changes: Change[] = [],
    shells: Part[] = [];
  let edition: Finish = "CHALK",
    frost: ReturnType<typeof scattering> | undefined;
  function link(mesh: Part, plug: boolean) {
    const { material } = mesh;
    let blue: THREE.MeshStandardMaterial,
      plain: THREE.MeshStandardMaterial,
      braided: THREE.MeshStandardMaterial,
      contact: THREE.Object3D;
    changes.push((code) => {
      if (code === "CHALK") mesh.material = material;
      else if (code === "G3") mesh.material = blue ??= jacket(material, plug);
      else {
        mesh.material =
          code === "GOLD" ? (braided ??= jacket(material, plug, true)) : (plain ??= material.clone());
        mesh.material.color.set(code === "CLEAR" ? (plug ? 0x83a1ae : 0x67818b) : palettes[code].cord!);
      }
      if (plug && translucent(code)) contact ??= connector(mesh);
      if (contact) contact.visible = translucent(code);
    });
  }
  // Keep the original material for Chalk. All solid plastic palettes can
  // reuse one tinted copy per source material, including the cap's ribs.
  const variants = new Map<
    THREE.MeshStandardMaterial,
    Partial<Record<Variant, THREE.MeshStandardMaterial>>
  >();
  function surface(original: THREE.MeshStandardMaterial, code: Finish, colour: number | undefined) {
    if (code === "CHALK") return original;
    if (!variants.has(original)) variants.set(original, {});
    const cache = variants.get(original)!;
    if (code === "G3") return (cache.bondi ??= bondi(original, frost!.texture));
    if (code === "CLEAR") return (cache.clear ??= resin(original));
    const cap = original.name.startsWith("PBT");
    const m = code === "GOLD" ? (cache.gold ??= gold(original, cap)) : (cache.plastic ??= original.clone());
    m.color.set(colour!);
    if (cap) (materialData(m).base ??= new THREE.Color()).copy(m.color);
    return m;
  }
  function register(mesh: Part, key?: Key) {
    const { material, castShadow, renderOrder } = mesh;
    shells.push(mesh);
    const role = material.name.endsWith("Plinth") ? "bottom" : "body";
    function apply(code: Finish) {
      const p = palettes[code];
      const colour = key ? capColours(p, key)[0] : p[role as "body" | "bottom"];
      mesh.material = surface(material, code, colour);
      mesh.castShadow = castShadow && !translucent(code);
      // Draw the caps after the backlight, PCB overlays and interior ribs.
      if (key) mesh.renderOrder = translucent(code) ? (mesh.name === "Moulding" ? 3 : 4) : renderOrder;
    }
    changes.push(apply);
    if (edition !== "CHALK") apply(edition);
  }
  for (const group of groups) {
    const { layer, side, cable } = nodeData(group);
    if (layer === 1 && side) changes.push(engrave(group));
    if (cable) link(group as Part, false);
    if (!side || (layer !== 1 && layer !== 3)) continue;
    group.traverse((mesh) => {
      if (!isPart(mesh)) return;
      if (nodeData(mesh).name?.endsWith("|  plug")) link(mesh, true);
      if (layer === 1 && mesh.material.name.startsWith("Poron")) {
        const { material } = mesh;
        let sheet: THREE.MeshStandardMaterial;
        changes.push((code) => {
          mesh.material = translucent(code) ? (sheet ??= damper(material)) : material;
        });
      }
      if (/^(ABS|Titanium)/.test(mesh.material.name)) register(mesh);
    });
  }
  for (const key of keys) {
    key.cap.traverse((mesh) => {
      if (!isPart(mesh)) return;
      if (mesh.material === key.material) register(mesh, key);
      if (!mesh.material.name.startsWith("Ink")) return;
      // The GLB shares inks across keys. Only share the tinted ink between
      // a key and its cutaway, so e.g. one coloured letter stays local.
      const source = mesh.material;
      mesh.material = source.clone();
      changes.push((code) => mesh.material.color.set(capColours(palettes[code], key)[1] ?? source.color));
    });
  }
  // A cutaway can first be opened in any finish. Start every cached
  // copy in its original state, independent of the current stroke.
  function copyCap(key: Key) {
    const copy = key.cap.clone();
    copy.rotation.set(0, 0, 0);
    const material = key.material.clone();
    material.color.copy(key.base);
    material.emissive.set(0);
    copy.traverse((mesh) => {
      if (!isPart(mesh) || mesh.material !== key.cap.material) return;
      mesh.material = material;
      mesh.renderOrder = 0;
      mesh.castShadow = mesh.name !== "Moulding";
      register(mesh, key);
    });
    return copy;
  }
  function select(code: Finish) {
    if (code === edition) return;
    if (edition === "G3") frost!.dispose();
    edition = code;
    if (edition === "G3") frost ??= scattering(shells);
    for (const apply of changes) apply(edition);
  }
  function renderScene(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    if (edition === "G3") frost!.render(renderer, scene, camera);
    renderer.render(scene, camera);
  }
  function dispose() {
    for (const cache of variants.values()) for (const m of Object.values(cache)) m.dispose();
    frost?.dispose();
  }
  return { copyCap, select, renderScene, dispose };
}
