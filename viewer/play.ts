import * as THREE from "three";
import { separate, stabilizers, positionStem, positionCap, flick } from "./parts.ts";
import { moulding } from "./finish.ts";
import { createEditions } from "./editions.ts";
import { switcher } from "./switcher.ts";
import { startStroke, stroke } from "./stroke.ts";
import { circuit, plateFlex } from "./signal.ts";
import { keyCode, keyInput, legends } from "./input.ts";
import { isPart, materialData, nodeData, type Key, type Part, type Side, type Stage } from "./types.ts";
import type { Finish } from "./palettes.ts";
import type { Sound, Take } from "./sound.ts";
import type { Layout } from "./layout.ts";
import type { Inspection } from "./inspection.ts";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

type Hits = Map<THREE.Object3D, Key[]>;
type Drag = ReturnType<typeof flick> & { gliss?: boolean; tap?: boolean };
type Grip = {
  drag: Drag;
  id: number;
  x: number;
  y: number;
  moved: boolean;
  brass: boolean;
  side: Side | null | undefined;
};
type Press = {
  key: Key;
  id: number;
  x: number;
  y: number;
  timer?: ReturnType<typeof setTimeout>;
  sounded?: boolean;
  stroke?: number;
};

function lightTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, "#fff");
  glow.addColorStop(0.38, "rgba(255,255,255,.82)");
  glow.addColorStop(0.7, "rgba(255,255,255,.28)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// Each half draws all 29/33 matching switches in six batches. Keep the
// instance-to-key mapping so even a bare switch can be picked and depressed.
function switches(layer: THREE.Object3D, keys: Key[], hits: Hits, texture: THREE.Texture) {
  const sockets = layer.children.filter((o) => /MX\s+\|\s+\d+$/.test(nodeData(o).name ?? ""));
  const order = sockets.map((socket) => keys.find((k) => k.id === Number(nodeData(socket).name!.slice(-2)))!);
  if (order.length !== keys.length || order.some((k) => !k)) throw Error("Missing switch");
  stabilizers(
    layer.children.find((o) => nodeData(o).name?.endsWith("|  stabilizers"))!,
    keys,
    hits,
  );
  // Fixed night backlighting. It never reacts to input.
  const glow = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: texture,
      color: new THREE.Color(1, 0.24, 0.046),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }),
    order.length,
  );
  const matrix = new THREE.Matrix4();
  for (const [index, part] of (sockets[0].children as Part[]).entries()) {
    const batch = new THREE.InstancedMesh(part.geometry, part.material, order.length);
    batch.castShadow = batch.receiveShadow = true;
    hits.set(batch, order);
    const stem = part.material.name.includes("Mandarin");
    const shell = part.material.name.includes("Pearl");
    if (stem) {
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Keep the hit surface at rest during travel. At a shallow viewing
      // angle a rapid second tap could otherwise land on the row behind it.
      const targets = sockets.map((socket) => socket.children[index]);
      targets.forEach((mesh, i) => hits.set(mesh, [order[i]]));
      batch.raycast = (ray, results) => ray.intersectObjects(targets, false, results);
    }
    sockets.forEach((socket, i) => {
      socket.updateMatrix();
      socket.children[index].updateMatrix();
      batch.setMatrixAt(i, matrix.multiplyMatrices(socket.matrix, socket.children[index].matrix));
      order[i].batches.push(batch);
      if (stem) {
        order[i].stem = batch;
        order[i].stemTop = part.geometry.boundingBox!.max.y;
      }
      if (shell) order[i].shell = batch;
    });
    layer.add(batch);
  }
  sockets.forEach((socket, i) => {
    socket.visible = false;
    const key = order[i];
    key.socket = socket;
    key.index = i;
    matrix.makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(key.width + 1, 2, 1));
    matrix.setPosition(socket.position.x, 0.731, socket.position.z);
    glow.setMatrixAt(i, matrix);
  });
  layer.add(glow);
  return glow;
}

function buildKeys(
  groups: THREE.Object3D[],
  hits: Hits,
  backlights: ReturnType<typeof switches>[],
  plates: ReturnType<typeof plateFlex>[],
) {
  const texture = lightTexture();
  const keys: Key[] = [];
  for (const caps of groups.filter((g) => nodeData(g).layer === 5)) {
    const side = nodeData(caps).side!;
    const half = (caps.children as Part[]).map((cap) => {
      // GLTFLoader preserves the original Blender name here, including "/".
      const [, number, label] = nodeData(cap).name!.match(/Key\s+\|\s+(\d+)\s+(.+)$/)!;
      const material = cap.material.clone();
      const width = cap.geometry.boundingBox!.getSize(new THREE.Vector3()).x;
      const center = cap.geometry.boundingBox!.getCenter(new THREE.Vector3()).y;
      // The switch and signal parts are attached below, once per half.
      const key = {
        cap,
        side,
        id: Number(number),
        label,
        code: keyCode(label, side),
        width,
        material,
        home: cap.position.clone(),
        center,
        batches: [],
        offset: 0,
        lift: 0,
        tilt: 0,
        legend: legends(cap, label),
        base: material.color.clone(),
        held: 0,
        since: -Infinity,
        until: -Infinity,
        depth: 0,
        capDepth: 0,
        press: 0,
        switchPress: 0,
        force: 0,
        contact: false,
        registered: false,
        pads: 0,
        light: 0,
      } as Partial<Key> as Key;
      moulding(cap, width, material);
      cap.traverse((o) => {
        if (!isPart(o)) return;
        hits.set(o, [key]);
        if (o.material.name.startsWith("PBT")) o.material = material;
      });
      return key;
    });
    const layer = (id: number) => groups.find((g) => nodeData(g).side === side && nodeData(g).layer === id)!;
    const board = layer(2),
      sockets = layer(4);
    backlights.push(switches(sockets, half, hits, texture));
    plates.push(plateFlex(layer(3), half));
    for (const key of half) key.signal = circuit(board, sockets, key, texture);
    keys.push(...half);
  }
  if (keys.length !== 62 || keys.some((k) => !k.shell || !k.stem)) throw Error("Incomplete key mapping");
  return keys;
}

export function createKeyboard({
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
}: {
  groups: THREE.Object3D[];
  canvas: HTMLCanvasElement;
  camera: THREE.OrthographicCamera;
  renderer: THREE.WebGLRenderer;
  requestDraw: () => void;
  snapshot: () => HTMLCanvasElement | null;
  reduced: MediaQueryList;
  lighting: (night: boolean) => void;
  layout: Layout;
  orbit: OrbitControls;
  inspect: (key?: Key, stem?: boolean) => void;
  play: Sound;
  take?: Take;
  signal: AbortSignal;
}) {
  const clock = take ?? performance;
  const $ = (id: string) => document.getElementById(id)!;
  const hits: Hits = new Map();
  const backlights: ReturnType<typeof switches>[] = [],
    plates: ReturnType<typeof plateFlex>[] = [];
  const keys = buildKeys(groups, hits, backlights, plates);
  const edition = createEditions(groups, keys);
  let last = keys.find((k) => k.code === "KeyF")!,
    detail: Inspection | null = null;
  const bindings = new Map<string, Key[]>();
  for (const key of keys) {
    if (!bindings.has(key.code)) bindings.set(key.code, []);
    bindings.get(key.code)!.push(key);
  }
  const rays = new THREE.Raycaster(),
    point = new THREE.Vector2();
  const hoverDevice = matchMedia("(hover:hover) and (pointer:fine)");
  let night = false,
    hover: Key | null = null,
    pointer: Press | null = null;
  let regions: ReturnType<typeof region>[] | null = null;
  let separation = 0,
    fit = 1,
    exposed = 0;
  let hoverFrame = 0,
    hitSide: Side | null | undefined,
    hitLayer: number | null | undefined;
  let cord: number | null | undefined,
    brass = false,
    grip: Grip | null = null;

  function invalidate() {
    regions = null;
  }
  function setSeparation(capLift: number, amount: number, stages: Stage[]) {
    separate(keys, amount, stages, reduced.matches);
    separation = THREE.MathUtils.smoothstep(amount, 0, 0.68);
    fit = 1 - THREE.MathUtils.smoothstep(capLift, 0, 0.88);
    exposed = THREE.MathUtils.smoothstep(amount, 0.34, 0.56);
    for (const light of backlights) {
      light.material.opacity =
        (0.48 - 0.31 * THREE.MathUtils.smoothstep(capLift, 0, 0.2)) *
        (1 - THREE.MathUtils.smoothstep(amount, 0.33, 0.52));
    }
    regions = null;
  }
  // Transparent mouldings are still solid. Ignore only the light overlays,
  // shadow planes and markings when testing for contact.
  const solid = (o: THREE.Object3D) => {
    const { material } = o as Part;
    return !material.transparent || !!materialData(material).solid;
  };
  // Test near layers first. A hit on a cap usually rules out the hundreds
  // of thousands of triangles below it. Leave room for full key travel.
  function region(group: THREE.Object3D) {
    const meshes: Part[] = [];
    group.traverseVisible((o) => {
      if (isPart(o) && solid(o)) meshes.push(o);
    });
    const bounds = new THREE.Box3().setFromObject(group).expandByScalar(0.14);
    return { meshes, bounds, side: nodeData(group).side, layer: nodeData(group).layer, distance: Infinity };
  }
  const entry = new THREE.Vector3();
  function pick(e: PointerEvent): Key | null {
    hitSide = hitLayer = cord = null;
    brass = false;
    const box = canvas.getBoundingClientRect();
    point.set(((e.clientX - box.left) * 2) / box.width - 1, 1 - ((e.clientY - box.top) * 2) / box.height);
    rays.setFromCamera(point, camera);
    if (detail) {
      const onSwitch = rays.intersectObject(detail.root).some((hit) => solid(hit.object));
      return onSwitch ? detail.key : null;
    }
    regions ??= groups.map(region);
    for (const area of regions) {
      area.distance = rays.ray.intersectBox(area.bounds, entry)
        ? entry.distanceTo(rays.ray.origin)
        : Infinity;
    }
    regions.sort((a, b) => a.distance - b.distance);
    let hit: THREE.Intersection<Part> | undefined;
    for (const area of regions) {
      if (area.distance >= (hit?.distance ?? Infinity)) break;
      const closest = rays.intersectObjects<Part>(area.meshes, false)[0];
      if (closest && (!hit || closest.distance < hit.distance)) {
        hit = closest;
        hitSide = area.side;
        hitLayer = area.layer;
      }
    }
    cord = layout.hitCord(rays.ray, e.pointerType === "touch", hit);
    brass = hitLayer === 1 && !!hit?.object.material.name.startsWith("Brass");
    // Test a visible footprint directly.
    // Never pick through a fitted switch or through the underside.
    if (hitLayer === 2 && exposed > 0) {
      const pcb = groups.find((g) => nodeData(g).side === hitSide && nodeData(g).layer === 2)!;
      const p = pcb.worldToLocal(hit!.point);
      if (p.y > 0.52)
        return (
          keys.find(
            (k) => k.side === hitSide && Math.abs(p.x - k.home.x) < 0.412 && Math.abs(p.z - k.home.z) < 0.412,
          ) ?? null
        );
    }
    if (!hit) return null;
    const targets = hits.get(hit.object);
    if (!targets) return null;
    return targets.length === 1 ? targets[0] : targets[hit.instanceId ?? hit.face!.a];
  }
  function setHover(key: Key | null) {
    if (hover === key) return;
    hover = key;
    canvas.classList.toggle("playable", !!key);
    requestDraw();
  }
  function clearHover() {
    cancelAnimationFrame(hoverFrame);
    hoverFrame = 0;
    setHover(null);
  }
  function contact() {
    play.damp(hitLayer === 1 && !brass ? hitSide : null);
    canvas.classList.toggle("pluck", cord != null);
    canvas.classList.toggle("ring", !!brass);
  }
  function clearContact() {
    play.damp(null);
    canvas.classList.remove("pluck", "ring");
  }

  function down(key: Key, alternate = false) {
    const now = clock.now();
    clearTimeout(key.releaseTimer);
    if (!key.held) {
      key.alternate = alternate;
      startStroke(key, now, separation, reduced.matches, !!detail);
    }
    key.pressure = null;
    key.held++;
    requestDraw();
  }
  function up(key: Key, audible: boolean) {
    key.held = Math.max(key.held - 1, 0);
    const now = clock.now();
    key.until = Math.max(key.until, now);
    if (audible && !detail && !key.held) {
      const delay = key.until - now;
      if (delay && !take)
        key.releaseTimer = setTimeout(() => {
          if (!detail) play(key, true);
        }, delay);
      else play(key, true, delay / 1000);
    }
    requestDraw();
  }
  const amber = new THREE.Color(0xff600d),
    peach = new THREE.Color(0xffab47);
  const tint = new THREE.Color();
  function update(now: number) {
    for (const light of backlights) light.visible = night && light.material.opacity > 0;
    let moving = false;
    for (const key of keys) {
      const previous = key.depth;
      if (stroke(key, now, reduced.matches)) moving = true;
      if (previous !== key.depth) {
        positionStem(key);
        if (!key.depth || key.depth === 1) renderer.shadowMap.needsUpdate = true;
      }
      if (positionCap(key, now)) {
        invalidate();
        renderer.shadowMap.needsUpdate = true;
        if (key.spin?.end != null) moving = true;
      }
      const over = key === hover ? 0.18 : 0;
      const strength = Math.max(key.press, over);
      const shell = Math.max(key.switchPress, over);
      key.signal(night, fit);
      if (key.legend) {
        key.legend(key.cap, key.press > 0, key.alternate);
        if (detail?.key === key) key.legend(detail.cap, key.press > 0, key.alternate);
      }
      if (key.strength === strength && key.shellTint === shell && key.night === night) continue;
      key.strength = strength;
      key.shellTint = shell;
      key.night = night;
      const orange = key.label === "return";
      const material = key.cap.material;
      material.color
        .copy(materialData(material).base ?? key.base)
        .lerp(orange ? peach : amber, strength * 0.94);
      material.emissive.copy(amber).multiplyScalar(strength * (night ? 0.85 : 0.32));
      key.shell.setColorAt(key.index, tint.setRGB(1 + shell * 3, 1 - shell * 0.47, 1 - shell * 0.85));
      key.shell.instanceColor!.needsUpdate = true;
    }
    for (const flex of plates) flex(exposed, reduced.matches);
    if (moving) requestDraw();
  }

  $("night").onclick = () => {
    night = !night;
    document.body.classList.toggle("night", night);
    $("night").setAttribute("aria-pressed", String(night));
    $("night").title = night ? "Day mode" : "Night mode";
    lighting(night);
    requestDraw();
  };
  // A pointer click on a toolbar button shouldn't make the next Space or
  // Enter activate it again. Keep keyboard navigation and activation native.
  document.addEventListener(
    "click",
    (e) => {
      const button = (e.target as Element).closest?.("button");
      if (e.detail && button && button === document.activeElement) button.blur();
    },
    { signal },
  );

  // Allow OrbitControls to take the initial capture. Small hand tremors
  // stay on the key; dragging or adding a second finger cancels the tap.
  function impact(delay = 0) {
    if (pointer && !pointer.sounded) {
      pointer.sounded = true;
      if (!detail) play(pointer.key, false, delay);
    }
  }
  // In the cutaway, catch the stem at its current depth. Project the
  // stroke onto the screen so zooming in gives finer finger control.
  function pressByHand(e: PointerEvent) {
    if (!pointer) return false;
    const { key, x, y } = pointer;
    if (detail?.key !== key || key.held !== 1) return false;
    if (!pointer.stroke) {
      if (Math.abs(e.clientX - x) >= Math.abs(e.clientY - y)) return false;
      const pixels = (canvas.clientHeight * camera.zoom) / (camera.top - camera.bottom);
      const stroke = 0.132 * pixels * camera.matrixWorld.elements[5];
      if (stroke < 8) return false;
      clearTimeout(pointer.timer);
      pointer.stroke = stroke;
      key.pressure = Math.max(0, detail.depth);
      canvas.classList.add("pressing");
    }
    key.pressure = THREE.MathUtils.clamp(key.pressure! + (e.clientY - y) / pointer.stroke, 0, 1);
    pointer.y = e.clientY;
    requestDraw();
    return true;
  }
  function finish(commit: boolean) {
    if (!pointer) return;
    clearTimeout(pointer.timer);
    if (pointer.stroke) {
      canvas.classList.remove("pressing");
      pointer.key.until = -Infinity;
    } else if (commit) {
      last = pointer.key;
      impact();
    }
    // Swiping across bare switches plays the notes but isn't typing.
    input.tap(commit && !pointer.stroke && !grip?.moved ? pointer.key.label : null);
    up(pointer.key, commit && !!pointer.sounded);
    if (!commit && !pointer.key.held) pointer.key.until = -Infinity;
    pointer = null;
  }
  function drop(commit = false) {
    if (!grip) return;
    if (grip.moved || grip.drag.tap) grip.drag.finish(commit);
    grip = null;
    orbit.enableRotate = true;
    canvas.classList.remove("moving");
    clearContact();
  }
  // Start with a solid hit, then follow projected stem centres. Picking the
  // faces between stems can catch the far row through a gap at low angles.
  function sweep(e: PointerEvent, first: Key): Drag {
    let x = e.clientX,
      y = e.clientY,
      current = first,
      previous = e.timeStamp;
    const pitch = (canvas.clientWidth * camera.zoom) / (camera.right - camera.left);
    const centres = keys.map((key) => {
      const p = key.socket.localToWorld(new THREE.Vector3(0, key.stemTop - 0.04, 0)).project(camera);
      return { key, x: ((p.x + 1) * canvas.clientWidth) / 2, y: ((1 - p.y) * canvas.clientHeight) / 2 };
    });
    function nearest(x: number, y: number) {
      let next: Key | null = null,
        best = 0.55 * pitch;
      for (const p of centres) {
        const distance = Math.hypot(p.x - x, p.y - y);
        if (distance < best) {
          next = p.key;
          best = distance;
        }
      }
      return next;
    }
    return {
      move(event: PointerEvent) {
        const dx = event.clientX - x,
          dy = event.clientY - y;
        const count = THREE.MathUtils.clamp(Math.ceil(Math.hypot(dx, dy) / (0.32 * pitch)), 1, 48);
        const interval = THREE.MathUtils.clamp(event.timeStamp - previous, 0, 38) / 1000;
        for (let i = 1; i <= count; i++) {
          const next = nearest(x + (dx * i) / count, y + (dy * i) / count);
          if (!next || next === current) continue;
          finish(true);
          current = next;
          pointer = { key: next, id: e.pointerId, x: e.clientX, y: e.clientY };
          down(next);
          impact((interval * i) / count);
        }
        previous = event.timeStamp;
        x = event.clientX;
        y = event.clientY;
      },
      finish,
      gliss: true,
    };
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      clearHover();
      if (pointer || grip) {
        finish(false);
        drop();
        return;
      }
      if (!e.isPrimary || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
      const key = pick(e);
      contact();
      if (e.altKey) {
        if (key && !detail) inspect(key, hitLayer === 4);
        return;
      }
      let drag: Drag | undefined;
      if (cord != null) {
        drag = layout.pluck(e, cord);
        drag.tap = true;
      } else if (hitLayer === 4 && key) drag = sweep(e, key);
      else if (hitLayer === 5 && key?.detached && !reduced.matches)
        drag = flick(key, e, camera, canvas, requestDraw, play);
      else if (!detail) drag = layout.begin(e, hitSide);
      if (drag) {
        grip = { drag, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, brass, side: hitSide };
        orbit.enableRotate = false;
      }
      if (!key) return;
      pointer = { key, id: e.pointerId, x: e.clientX, y: e.clientY, timer: setTimeout(impact, 100) };
      down(key);
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (grip?.id === e.pointerId) {
        if (!grip.moved) {
          if (Math.hypot(e.clientX - grip.x, e.clientY - grip.y) < (e.pointerType === "touch" ? 9 : 5))
            return;
          grip.moved = true;
          canvas.classList.add("moving");
          if (grip.drag.gliss) impact();
          else finish(false);
        }
        grip.drag.move(e);
        regions = null;
        return;
      }
      if (pointer && pointer.id === e.pointerId) {
        const small =
          !pointer.stroke &&
          Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) < (e.pointerType === "touch" ? 9 : 5);
        if (small || pressByHand(e)) {
          e.stopPropagation();
          return;
        }
        finish(false);
      }
      if (e.buttons || e.pointerType === "touch" || !hoverDevice.matches) return;
      cancelAnimationFrame(hoverFrame);
      hoverFrame = requestAnimationFrame(() => {
        setHover(pick(e));
        contact();
      });
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (grip?.id === e.pointerId) {
        if (grip.brass && !grip.moved) play.brass(grip.side!, (2 * e.clientX) / canvas.clientWidth - 1);
        drop(true);
      }
      if (pointer?.id !== e.pointerId) return;
      const key = pointer.key;
      finish(true);
      if (e.pointerType !== "touch" && hoverDevice.matches) setHover(key);
    },
    { signal },
  );
  for (const event of ["pointercancel", "lostpointercapture"] as const) {
    canvas.addEventListener(
      event,
      (e) => {
        if (pointer?.id === e.pointerId) finish(false);
        if (grip?.id === e.pointerId) drop();
      },
      { signal },
    );
  }
  canvas.addEventListener(
    "pointerleave",
    () => {
      clearHover();
      clearContact();
    },
    { signal },
  );

  function select(code: Finish) {
    edition.select(code);
    invalidate();
    for (const key of keys) key.strength = undefined;
    renderer.shadowMap.needsUpdate = true;
    requestDraw();
  }
  const discover = take ? undefined : switcher({ select, play, snapshot, reduced, signal });
  const input = keyInput(
    bindings,
    (match, alternate, implied) => {
      if (detail && pointer) finish(false);
      clearHover();
      if (!implied) {
        last = match.includes(last) ? last : match[0];
        if (detail) detail.choose(last);
      }
      match.forEach((k) => down(k, alternate));
      if (!detail) match.forEach((k) => play(k));
    },
    (match, audible) => match.forEach((k) => up(k, audible)),
    discover,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        (e.target as HTMLElement).isContentEditable ||
        (e.target as Element).matches?.("input:not([type=range]), textarea, select")
      ) {
        input.tap(null);
        return;
      }
      input.down(e);
    },
    { signal },
  );
  window.addEventListener("keyup", input.up, { signal });
  function cancel() {
    drop();
    finish(false);
    clearHover();
    clearContact();
    input.cancel();
  }
  window.addEventListener("blur", cancel, { signal });
  window.addEventListener(
    "hashchange",
    () => {
      if (location.hash === "#credits") cancel();
    },
    { signal },
  );
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) cancel();
    },
    { signal },
  );
  function setInspection(view: Inspection | null) {
    drop();
    finish(false);
    clearHover();
    clearContact();
    detail = view;
    if (detail) last = detail.key;
  }
  function dispose() {
    cancelAnimationFrame(hoverFrame);
    clearTimeout(pointer?.timer);
    for (const key of keys) clearTimeout(key.releaseTimer);
    edition.dispose();
  }
  return {
    setSeparation,
    clearHover,
    update,
    setInspection,
    invalidate,
    dispose,
    copyCap: edition.copyCap,
    renderScene: edition.renderScene,
    get last() {
      return last;
    },
  };
}
