import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createKeyboard } from "./play.ts";
import { createLayout } from "./layout.ts";
import { dress } from "./finish.ts";
import { createInspection } from "./inspection.ts";
import { switchSound, type Take } from "./sound.ts";
import { createOptics } from "./optics.ts";
import { isPart, nodeData, type Key, type Part, type Stage } from "./types.ts";

const canvas = document.querySelector("canvas")!;
const status = document.querySelector<HTMLElement>("#status")!;
const range = document.querySelector<HTMLInputElement>("#explode")!;
const controls = document.querySelector("footer")!;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const $ = (id: string) => document.getElementById(id)!;
const rad = Math.PI / 180;

// The offline page carries the model; the website downloads it on its own.
async function packedModel() {
  if (!MODEL_URL) return new Blob([Uint8Array.from(atob(MODEL_DATA), (c) => c.charCodeAt(0))]).stream();
  const response = await fetch(MODEL_URL);
  if (!response.ok || !response.body) throw Error("Model download failed: " + response.status);
  return response.body;
}
async function load() {
  const stream = (await packedModel()).pipeThrough(new DecompressionStream("gzip"));
  const bytes = await new Response(stream).arrayBuffer();
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, "");
}

// A signed distance to the rounded footprint gives a tight contact edge
// and a wider penumbra, including in browsers without Canvas blur filters.
function shadowMap() {
  const w = 512,
    h = 432;
  const pixels = new Uint8Array(w * h * 4);
  const passes = [
    [25, 0.22, 11],
    [11, 0.29, 6],
    [4, 0.39, 2],
    [1.3, 0.3, 0.6],
  ];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let light = 1;
      for (const [blur, opacity, offset] of passes) {
        const dx = Math.abs(x - w / 2 - offset) - 142,
          dy = Math.abs(y - h / 2 - offset * 0.38) - 102;
        const d = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(0, Math.max(dx, dy)) - 18;
        light *= 1 - opacity * (1 - THREE.MathUtils.smoothstep(d, -2 * blur, 2 * blur));
      }
      const i = 4 * (y * w + x);
      pixels[i] = 18;
      pixels[i + 1] = 26;
      pixels[i + 2] = 34;
      pixels[i + 3] = 255 * (1 - light);
    }
  const map = new THREE.DataTexture(pixels, w, h);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
let contact: THREE.DataTexture | undefined;
function shadow(width: number, depth = 5.72) {
  contact ??= shadowMap();
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry((width * 512) / 320, (depth * 432) / 240),
    new THREE.MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.01;
  return mesh;
}

function lightStudio(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  // The reflections are rendered on the GPU, so a lost context takes them too.
  function reflections() {
    const room = new RoomEnvironment();
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(13, 0.25, 0.13),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(21, 22, 24) }),
      );
      strip.position.set(s * 1.5, 9 + s * 3, s * 10);
      strip.rotation.y = s * 0.21;
      room.add(strip);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = pmrem.fromScene(room, 0.025);
    room.dispose();
    pmrem.dispose();
    scene.environment = target.texture;
    return target;
  }
  let environment = reflections();
  scene.environmentIntensity = 0.56;
  const key = new THREE.DirectionalLight();
  key.position.set(-14, 28, 12);
  key.target.position.y = 7;
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 0.1, far: 60 });
  key.shadow.normalBias = 0.018;
  key.shadow.bias = -0.0002;
  key.shadow.radius = 3;
  const rim = new THREE.DirectionalLight(0xe4f0ff, 1.12);
  rim.position.set(6, 7, -9);
  const fill = new THREE.HemisphereLight(0xf6f9ff, 0xd4d0ca, 0.44);
  scene.add(key, key.target, rim, fill);
  function lighting(night: boolean) {
    scene.environmentIntensity = night ? 0.26 : 0.56;
    key.intensity = night ? 1 : 2.08;
    key.color.set(night ? 0xcad9ff : 0xfff8ef);
    rim.intensity = night ? 0.96 : 1.12;
    rim.color.set(night ? 0x91bdff : 0xe4f0ff);
    fill.intensity = night ? 0.16 : 0.44;
    renderer.toneMappingExposure = night ? 0.75 : 0.76;
  }
  let close = false;
  lighting.inspect = (active: boolean) => {
    if (active === close) return;
    close = active;
    const span = active ? 2.55 : 15;
    key.target.position.y = active ? 1 : 7;
    Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = active ? 0.002 : 0.018;
    key.shadow.bias = active ? -0.000025 : -0.0002;
    key.shadow.radius = active ? 5 : 3;
    renderer.shadowMap.needsUpdate = true;
  };
  // The old GPU objects died with their context. Forget them, don't delete them.
  lighting.restore = () => {
    environment = reflections();
    key.shadow.map = null;
    renderer.shadowMap.needsUpdate = true;
  };
  lighting.dispose = () => {
    environment.dispose();
    key.shadow.dispose();
  };
  lighting(false);
  return lighting;
}

// Approximate the occlusion between closely spaced keys without
// a fullscreen postprocessing pass. The original GLB stays unmodified.
function shadeSkirts(layer: THREE.Object3D) {
  const shaded = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  layer.traverse((mesh) => {
    if (!isPart(mesh) || !mesh.material.name.startsWith("PBT")) return;
    const g = mesh.geometry;
    if (!g.hasAttribute("color")) {
      g.computeBoundingBox();
      const { position, normal } = g.attributes;
      const colors = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i++) {
        const depth = g.boundingBox!.max.y - position.getY(i);
        const side = 1 - THREE.MathUtils.smoothstep(normal.getY(i), 0.3, 1);
        const ao = 1 - side * (0.045 + 0.32 * THREE.MathUtils.smoothstep(depth, 0, 0.32));
        colors.fill(ao, i * 3, i * 3 + 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    // The grey material is shared with the stabilizer sliders.
    if (!shaded.has(mesh.material)) {
      const m = mesh.material.clone();
      m.vertexColors = true;
      shaded.set(mesh.material, m);
    }
    mesh.material = shaded.get(mesh.material)!;
  });
}

// Shared geometry, materials and textures hear dispose() more than once,
// which Three ignores.
function disposeScene(scene: THREE.Object3D) {
  scene.traverse((o) => {
    const { geometry, material } = o as Partial<Part>;
    geometry?.dispose();
    if (!material) return;
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
    material.dispose();
  });
}

// An offline take advances the same scene one frame at a time. The regular
// viewer uses browser input and requestAnimationFrame exclusively.
export async function start(take?: Take) {
  // Everything that listens on the page lets go when this aborts.
  const teardown = new AbortController();
  const { signal } = teardown;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-12, 12, 12, -12, 0.01, 130);
  camera.position.set(0, 20, 40);
  const orbit = new OrbitControls(camera, canvas);
  orbit.zoomToCursor = true;
  orbit.minZoom = 0.55;
  orbit.maxZoom = 9;
  orbit.rotateSpeed = 0.72;
  orbit.zoomSpeed = 0.84;
  orbit.screenSpacePanning = true;
  const { scene: model, animations } = await load();
  // Use one key pitch as one viewer unit, leaving the GLB in metres.
  model.scale.setScalar(1 / 0.01905);
  scene.add(model);
  const lighting = lightStudio(scene, renderer);
  const groups: THREE.Object3D[] = [],
    modules: THREE.Object3D[] = [];
  const shadows: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  model.traverse((o) => {
    const { layer, side } = nodeData(o);
    if (layer !== undefined && layer > 0) groups.push(o);
    if (layer === 0 && side) modules.push(o);
    if (isPart(o)) {
      dress(o);
      o.castShadow = o.receiveShadow = true;
      if (o.material.name.startsWith("Ink")) {
        o.castShadow = false;
        o.material.polygonOffset = true;
        o.material.polygonOffsetFactor = -1;
        o.material.polygonOffsetUnits = -1;
      }
    }
  });
  if (groups.length !== 11 || modules.length !== 2) throw Error("Incomplete keyboard model");
  for (const o of groups) if (nodeData(o).layer === 5) shadeSkirts(o);
  for (const module of modules) {
    const shade = shadow(nodeData(module).side === "L" ? 7.96 : 8.96);
    module.add(shade);
    shadows.push(shade);
  }
  const closed = modules.map((m) => ({ position: m.position.clone(), rotation: m.quaternion.clone() }));
  const mixer = new THREE.AnimationMixer(model);
  const clip = animations[0],
    action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1).play();
  action.paused = true;

  // Measure the fully open gaps from the GLB. Open the top gap first so
  // the switches can be played while they're still seated in the plates.
  action.time = clip.duration;
  mixer.update(0);
  const play = switchSound($("sound") as HTMLButtonElement, camera, take);
  const layout = createLayout(
    modules,
    groups,
    closed,
    canvas,
    camera,
    () => {
      keyboard.invalidate();
      renderer.shadowMap.needsUpdate = true;
      requestDraw();
    },
    play,
    reduced,
  );
  shadows.push(layout.shade);
  const stopMark = (range.list as HTMLDataListElement).options[0];
  const capsOff = Number(stopMark.value) / 100;
  const positions: Record<string, string> = {
    0: "Assembled",
    [stopMark.value]: stopMark.label,
    100: "Fully exploded",
  };
  range.style.setProperty("--stop", `${stopMark.value}%`);
  const stages = [
    { layer: 2, start: 0.64, end: 1 },
    { layer: 3, start: 0.48, end: 0.82 },
    { layer: 4, start: capsOff, end: 0.64 },
    { layer: 5, start: 0, end: capsOff },
  ];
  let height = 0;
  const layers: Stage[] = stages.map((stage) => {
    const parts = groups.filter((g) => nodeData(g).layer === stage.layer);
    const gap = parts[0].position.y - height;
    height += gap;
    return { ...stage, parts, gap };
  });
  let amount = 0,
    motion = 0,
    preview: AbortController | null = null,
    scheduled = 0,
    inset = 0,
    offset = 0;
  let detail: ReturnType<typeof createInspection> | null = null,
    section: ReturnType<typeof createInspection> | null = null;
  let saved: { amount: number; position: THREE.Vector3; target: THREE.Vector3; zoom: number; stem: boolean };
  let capWidth = 0,
    sectionAmount = capsOff;
  const middle = new THREE.Vector3();
  const keyboard = createKeyboard({
    groups,
    canvas,
    camera,
    renderer,
    requestDraw,
    snapshot,
    reduced,
    lighting,
    layout,
    orbit,
    inspect,
    play,
    take,
    signal,
  });
  const optics = createOptics(renderer, scene, camera, model, lighting, requestDraw, keyboard.renderScene);
  let lastFrame = 0;
  function draw(now = performance.now()) {
    scheduled = 0;
    // A frame's timestamp can predate a draw made by hand, such as snapshot().
    if (layout.settle(THREE.MathUtils.clamp(now - lastFrame, 0, 32), reduced.matches, now)) resize();
    lastFrame = now;
    keyboard.update(now);
    const above = THREE.MathUtils.clamp((camera.position.y - orbit.target.y) / 9, 0, 1);
    if (detail) {
      if (detail.update(amount, now, reduced.matches, document.body.classList.contains("night")))
        renderer.shadowMap.needsUpdate = true;
      if (detail.moving) requestDraw();
      if (capWidth !== detail.width) {
        capWidth = detail.width;
        resize();
      }
      detail.shade.material.opacity = above;
    }
    for (const shade of shadows) shade.material.opacity = above;
    // Keep reset out of the way until there is a manual adjustment to undo.
    const adjusted =
      (!detail && layout.moved) ||
      Math.abs(camera.zoom - 1) > 0.001 ||
      orbit.target.distanceToSquared(middle) > 0.0001 ||
      Math.abs(orbit.getPolarAngle() - (90 - elevation()) * rad) > 0.001 ||
      Math.abs(orbit.getAzimuthalAngle() - (detail ? 19 : 0) * rad) > 0.001;
    $("reset").toggleAttribute("hidden", !adjusted);
    optics.render(now, detail);
  }
  function requestDraw() {
    if (!take && !scheduled && !signal.aborted) scheduled = requestAnimationFrame(draw);
  }
  // Capture the current pose before the finish changes. Copy immediately
  // after drawing so WebGL can still discard its buffer between frames.
  function snapshot() {
    const still = document.createElement("canvas");
    still.width = canvas.width;
    still.height = canvas.height;
    const context = still.getContext("2d");
    if (!context) return null;
    cancelAnimationFrame(scheduled);
    draw();
    context.drawImage(canvas, 0, 0);
    still.className = "imprint";
    still.setAttribute("aria-hidden", "true");
    still.style.background = getComputedStyle(document.body).backgroundImage;
    canvas.after(still);
    return still;
  }
  let shelfSpace = 0,
    shelfFrame = 0;
  const shelf = $("shelf");
  function fitShelf() {
    const end = shelf.hidden ? 0 : shelf.offsetHeight + 28;
    cancelAnimationFrame(shelfFrame);
    if (end === shelfSpace) return;
    const start = shelfSpace,
      t0 = performance.now();
    function tick(now: number) {
      const t = reduced.matches ? 1 : THREE.MathUtils.clamp((now - t0) / 175, 0, 1);
      shelfSpace = THREE.MathUtils.lerp(start, end, 1 - (1 - t) ** 3);
      resize();
      if (t < 1) shelfFrame = requestAnimationFrame(tick);
    }
    tick(t0);
  }
  const drawn = new THREE.Vector2();
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    // Compare CSS sizes. The drawing buffer is rounded at 125% or 150%.
    renderer.getSize(drawn);
    if (w !== drawn.x || h !== drawn.y) renderer.setSize(w, h, false);
    const aspect = w / h;
    const vertical = 11.6 + 8.8 * THREE.MathUtils.smoothstep(amount, 0.25, 1) + layout.extra;
    const horizontal = 22.44 + 1.66 * amount + 2 * layout.extra;
    let available = h - 2 * inset,
      raise = 0;
    if (shelfSpace) {
      // Use spare space above the board first. Only zoom out if the
      // raised caps would otherwise be cropped by the top of the canvas.
      const fraction = detail
        ? 0.5
        : THREE.MathUtils.lerp(0.395, 0.49, THREE.MathUtils.smoothstep(amount, 0, 0.33));
      const extent = fraction * (detail ? available : Math.min(available, (w * vertical) / horizontal));
      const lift = Math.max(0, extent + shelfSpace - available / 2);
      const shortfall = Math.max(0, lift - Math.max(0, h / 2 - offset - extent - 12));
      raise = lift - shortfall / 2;
      available -= shortfall / (fraction * 2);
    }
    available = Math.max(h * (shelfSpace ? 0.49 : 0.55), available);
    const size = detail
      ? Math.max(1.95, detail.width + 0.55, ((1.93 + detail.height(amount)) * w) / available)
      : Math.max(horizontal, (vertical * w) / available);
    camera.left = -size / 2;
    camera.right = size / 2;
    camera.top = size / (aspect * 2);
    camera.bottom = -camera.top;
    // Centre the object above the controls, keeping the full canvas for zoom.
    camera.setViewOffset(w, h, 0, offset + raise, w, h);
    requestDraw();
  }
  const capLift = () => THREE.MathUtils.smoothstep(amount, 0, capsOff);
  const elevation = () => (detail ? 21 - 8 * amount : 60 - 32.2 * capLift());
  function arrange() {
    layout.pose(amount);
    // Accumulate vertical gaps from the base up to keep the parts in order.
    let lift = 0;
    for (const { start, end, gap, parts } of layers) {
      lift += gap * THREE.MathUtils.smoothstep(amount, start, end);
      for (const part of parts) part.position.y = lift;
    }
    keyboard.setSeparation(capLift(), amount, layers);
    middle.set(0, 0.61 + lift / 2, -1.19 * (1 - capLift()));
  }
  const pan = new THREE.Vector3(),
    arm = new THREE.Vector3(),
    aim = new THREE.Spherical();
  function pose(value: number, reset = false) {
    const previous = elevation();
    pan.copy(orbit.target).sub(middle);
    aim.setFromVector3(arm.copy(camera.position).sub(orbit.target));
    amount = THREE.MathUtils.clamp(value, 0, 1);
    play.pose(amount, !!detail, reset);
    scene.environmentRotation.y = detail ? 0.14 : 0.43 * THREE.MathUtils.smoothstep(amount, 0.5, 1);
    if (detail) middle.set(0, 0.46 + detail.height(amount) / 2, 0);
    else arrange();
    const pct = Math.round(amount * 100);
    range.value = String(pct);
    range.setAttribute("aria-valuetext", positions[pct] || `${pct}% separated`);
    if (reset) {
      camera.zoom = 1;
      pan.set(0, 0, 0);
      aim.set(45, (90 - elevation()) * rad, (detail ? 19 : 0) * rad);
    } else {
      aim.phi = THREE.MathUtils.clamp(aim.phi + (previous - elevation()) * rad, 0.005, Math.PI - 0.005);
    }
    orbit.target.copy(middle).add(pan);
    camera.position.setFromSpherical(aim).add(orbit.target);
    orbit.update();
    renderer.shadowMap.needsUpdate = true;
    resize();
  }
  function stopMotion() {
    preview?.abort();
    preview = null;
    cancelAnimationFrame(motion);
    motion = 0;
  }
  function stop() {
    optics.cancel();
    stopMotion();
  }
  const boardLabel = canvas.getAttribute("aria-label")!;
  function prepareSection() {
    if (section) return;
    section = createInspection(shadow, play, keyboard.copyCap);
    section.choose(keyboard.last);
    optics.prepare(section);
    section.root.visible = false;
    scene.add(section.root);
  }
  function inspect(key?: Key, stem = false) {
    stopMotion();
    const previous = camera.clone();
    if (!detail) {
      saved = {
        amount,
        position: camera.position.clone(),
        target: orbit.target.clone(),
        zoom: camera.zoom,
        stem,
      };
      prepareSection();
      detail = section!;
      detail.choose(key || keyboard.last);
    } else {
      sectionAmount = amount;
      detail = null;
    }
    model.visible = !detail;
    section!.root.visible = !!detail;
    keyboard.setInspection(detail);
    $("inspect").setAttribute("aria-pressed", String(!!detail));
    $("inspect").setAttribute("aria-label", detail ? "Back to keyboard" : "Inspect switch");
    $("inspect").title = detail
      ? "Back to keyboard (Escape)"
      : "Inspect the last switch (or Alt-click a key)";
    canvas.setAttribute(
      "aria-label",
      detail
        ? "Switch cutaway. Press the switch or drag it vertically to control the spring. Type to inspect another key. Drag the background to rotate. Escape returns to the keyboard."
        : boardLabel,
    );
    pose(detail ? sectionAmount : saved.amount, true);
    if (!detail) {
      camera.position.copy(saved.position);
      camera.zoom = saved.zoom;
      camera.updateProjectionMatrix();
      orbit.target.copy(saved.target);
      orbit.update();
    }
    if (!reduced.matches) optics.travel(section!, !!detail, previous, saved.stem);
    else optics.cancel();
    canvas.focus({ preventScroll: true });
  }
  $("inspect").onclick = () => inspect();
  window.addEventListener(
    "keydown",
    (event) => {
      if (detail && event.key === "Escape") {
        event.preventDefault();
        if (!event.repeat) inspect();
      }
    },
    { capture: true, signal },
  );
  function moveTo(target: number, immediate: boolean) {
    stop();
    const start = performance.now(),
      from = amount;
    const duration = (detail ? 960 : 1340) * Math.abs(target - from);
    if (immediate || reduced.matches || duration < 1) return pose(target);
    function tick(now: number) {
      const t = reduced.matches ? 1 : THREE.MathUtils.clamp((now - start) / duration, 0, 1);
      pose(from + (target - from) * t);
      if (t < 1) motion = requestAnimationFrame(tick);
    }
    motion = requestAnimationFrame(tick);
  }
  // Show the first stop once per tab. Use the same positions as a manual
  // scrub, so a press or drag can take over exactly where the parts are.
  function previewSwitches() {
    if (reduced.matches || document.hidden) return;
    try {
      if (sessionStorage.getItem("keyboard.switchesShown")) return;
      sessionStorage.setItem("keyboard.switchesShown", "1");
    } catch {
      /* Local files may have no storage. */
    }
    preview = new AbortController();
    const { signal } = preview;
    for (const type of ["pointerdown", "wheel", "keydown", "click"])
      window.addEventListener(type, stopMotion, { capture: true, passive: true, signal });
    const finish = () => {
      stopMotion();
      pose(0);
    };
    document.addEventListener("visibilitychange", finish, { signal });
    reduced.addEventListener("change", finish, { signal });
    const deadline = performance.now() + 3200;
    let last: number | undefined,
      elapsed = 0;
    function tick(now: number) {
      // Allow a short shader warm-up, but skip a stalled preview on a
      // software renderer instead of moving the board much later.
      if (now > deadline) return finish();
      elapsed += Math.min(180, now - (last ?? now));
      last = now;
      // Rest, lift, pause over the exposed stems, then seat the caps.
      const lift = THREE.MathUtils.clamp(Math.min((elapsed - 400) / 820, (2440 - elapsed) / 780), 0, 1);
      if (elapsed >= 2440) return finish();
      if (amount !== lift * capsOff) pose(lift * capsOff);
      motion = requestAnimationFrame(tick);
    }
    motion = requestAnimationFrame(tick);
  }
  function zoom(scale: number) {
    stop();
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * scale, orbit.minZoom, orbit.maxZoom);
    camera.updateProjectionMatrix();
    orbit.update();
    requestDraw();
  }
  orbit.addEventListener("change", () => {
    keyboard.clearHover();
    requestDraw();
  });
  orbit.addEventListener("start", stop);
  range.onpointerdown = stop;
  range.oninput = () => moveTo(Number(range.value) / 100, true);
  $("open").onclick = (e) => moveTo(1, !e.detail);
  $("close").onclick = (e) => moveTo(0, !e.detail);
  const reset = () => {
    stop();
    if (!detail) layout.reset();
    pose(amount, true);
    canvas.focus({ preventScroll: true });
  };
  $("reset").onclick = reset;
  canvas.addEventListener(
    "keydown",
    (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const step = 8 * rad;
      switch (event.key.toLowerCase()) {
        case "arrowleft":
          orbit.rotateLeft(step);
          break;
        case "arrowright":
          orbit.rotateLeft(-step);
          break;
        case "arrowup":
          orbit.rotateUp(step);
          break;
        case "arrowdown":
          orbit.rotateUp(-step);
          break;
        case "pageup":
          zoom(1.25);
          break;
        case "pagedown":
          zoom(0.8);
          break;
        case "home":
          reset();
          break;
        default:
          return;
      }
      event.preventDefault();
      stop();
      orbit.update();
    },
    { signal },
  );
  function fit() {
    optics.cancel();
    const bounds = controls.getBoundingClientRect();
    offset = bounds.height / 2;
    inset = canvas.clientHeight - bounds.top - offset;
    resize();
  }
  // Dragging the window to another screen changes the ratio, not the CSS size.
  function watchRatio() {
    matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
      "change",
      () => {
        watchRatio();
        resize();
      },
      { once: true, signal },
    );
  }
  // Three restores its own state. Rebuild what only lived on the GPU.
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      optics.restore();
      lighting.restore();
      requestDraw();
    },
    { signal },
  );
  const observers: ResizeObserver[] = [];
  let idle = 0;
  function dispose() {
    if (signal.aborted) return;
    stop();
    teardown.abort();
    for (const observer of observers) observer.disconnect();
    cancelAnimationFrame(scheduled);
    cancelAnimationFrame(shelfFrame);
    if (typeof window.cancelIdleCallback === "function") cancelIdleCallback(idle);
    else cancelAnimationFrame(idle);
    for (const control of document.querySelectorAll<HTMLElement>("button,input,#shelf"))
      control.onclick = control.oninput = control.onkeydown = control.onpointerdown = null;
    keyboard.dispose();
    play.dispose();
    optics.dispose();
    orbit.dispose();
    disposeScene(scene);
    lighting.dispose();
    renderer.dispose();
  }
  const viewer = { canvas, pose, middle, camera, draw, dispose };
  if (take) return viewer;
  for (const [target, callback] of [
    [canvas, fit],
    [shelf, fitShelf],
  ] as const) {
    const observer = new ResizeObserver(callback);
    observer.observe(target);
    observers.push(observer);
  }
  watchRatio();
  fit();
  pose(0, true);
  cancelAnimationFrame(scheduled);
  draw();
  status.hidden = true;
  previewSwitches();
  function warmUp() {
    prepareSection();
    play.preload();
  }
  idle =
    typeof window.requestIdleCallback === "function"
      ? requestIdleCallback(warmUp)
      : requestAnimationFrame(warmUp);
  return viewer;
}
