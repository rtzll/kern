import * as THREE from "three";
import { finish } from "./finish.ts";
import { nodeData, type Part, type Side } from "./types.ts";
import type { Sound } from "./sound.ts";

export type Layout = ReturnType<typeof createLayout>;
type Ends = [a: THREE.Vector3, b: THREE.Vector3, da: THREE.Vector3, db: THREE.Vector3];

// All distances, including the flexible part of the lead, are in key pitches.
const length = 8.62,
  radius = 0.085,
  steps = 96,
  sides = 20;
// Keep a bend at each strain relief even at maximum reach. A flatter
// curve can fold the inside of the tube through itself at the plug.
const minRise = 0.9;
const up = new THREE.Vector3(0, 1, 0);
const { clamp } = THREE.MathUtils;

// A pair of cubic curves leaves the strain reliefs along their axes and
// shares a horizontal tangent at the crown. Vary its rise to take up slack.
function loom() {
  const left = new THREE.CubicBezierCurve3(),
    right = new THREE.CubicBezierCurve3();
  const tmp = new THREE.Vector3(),
    last = new THREE.Vector3();
  const flare = Array.from({ length: steps + 1 }, (_, i) => {
    const u = (i * Math.PI) / steps;
    return -Math.sin(2 * u) * Math.sin(u) * (1.3 - 0.88 * Math.sin(u));
  });
  const offsets = flare.map(() => new THREE.Vector3());
  let slack = 0,
    scale = 0;
  function distort(push: THREE.Vector3, at: number) {
    // Both the offset and its derivative vanish at the plug.
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const envelope = Math.sin(Math.PI * u) ** 2 * (0.55 + 0.72 * Math.exp(-32 * (u - at) ** 2));
      offsets[i].copy(push).multiplyScalar(envelope);
    }
  }
  function shape(
    a: THREE.Vector3,
    b: THREE.Vector3,
    da: THREE.Vector3,
    db: THREE.Vector3,
    rise: number,
    force = 0,
  ) {
    scale = force;
    const z = Math.min(a.z, b.z) - rise,
      span = b.x - a.x;
    slack = clamp((rise - minRise) * 0.39, 0, 0.99);
    const handle = Math.min(span * 0.61, span * 0.29 + rise * 0.17);
    left.v0.copy(a);
    left.v1.copy(a).addScaledVector(da, 0.49 * (a.z - z) + 0.1);
    left.v3.set((a.x + b.x) * 0.5, 0.113, z);
    left.v2.copy(left.v3).setX(left.v3.x - handle);
    right.v0.copy(left.v3);
    right.v1.copy(right.v0).setX(right.v0.x + handle);
    right.v2.copy(b).addScaledVector(db, 0.49 * (b.z - z) + 0.1);
    right.v3.copy(b);
    let arc = 0;
    last.copy(a);
    for (let i = 1; i <= steps; i++) {
      point(i, tmp);
      arc += last.distanceTo(tmp);
      last.copy(tmp);
    }
    return arc;
  }
  function point(i: number, target: THREE.Vector3) {
    if (i <= steps / 2) left.getPoint((2 * i) / steps, target);
    else right.getPoint((2 * i) / steps - 1, target);
    target.x += flare[i] * slack;
    if (scale) target.addScaledVector(offsets[i], scale);
  }
  return { shape, point, distort };
}

// A reusable tube and a soft ribbon of shadow projected onto the desk.
function cable(original: Part) {
  function strip(n: number) {
    const geometry = new THREE.BufferGeometry(),
      indices: number[] = [];
    const count = (steps + 1) * (n + 1);
    for (const [name, size] of [
      ["position", 3],
      ["normal", 3],
      ["uv", 2],
    ] as const)
      geometry.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage),
      );
    for (let i = 0; i < steps; i++)
      for (let j = 0; j < n; j++) {
        const a = i * (n + 1) + j,
          b = a + n + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    geometry.setIndex(indices);
    return geometry;
  }
  const tube = strip(sides),
    ribbon = strip(1);
  const mesh = new THREE.Mesh(tube, finish(original.material, "plastic", 0.1));
  mesh.userData = original.userData;
  mesh.castShadow = mesh.receiveShadow = true;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const v = y / 127,
        d = (x - 63.5) / 64;
      ctx.fillStyle = `rgba(11,17,25,${(0.52 - 0.39 * v) * Math.exp(-d * d * 6)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  const shade = new THREE.Mesh(
    ribbon,
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c),
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  shade.material.map!.colorSpace = THREE.SRGBColorSpace;
  shade.material.forceSinglePass = true;
  mesh.add(shade);
  // The exported lead only animates in other viewers. The tube replaces it.
  original.parent!.add(mesh);
  original.removeFromParent();
  original.geometry.dispose();
  const path = loom(),
    points = Array.from({ length: steps + 1 }, () => new THREE.Vector3());
  const t = new THREE.Vector3(),
    n = new THREE.Vector3(),
    v = new THREE.Vector3(),
    dir = new THREE.Vector3();
  function bend(
    a: THREE.Vector3,
    b: THREE.Vector3,
    da: THREE.Vector3,
    db: THREE.Vector3,
    push: THREE.Vector3,
    at: number,
  ) {
    let lo = minRise,
      hi = 5;
    let force = 0;
    if (push && push.lengthSq() > 0.000001) {
      path.distort(push, at);
      force = 1;
      // Borrow only available slack. The arc solver includes the vibration.
      while (force > 0.001 && path.shape(a, b, da, db, lo, force) > length) force *= 0.75;
      if (force <= 0.001) force = 0;
    }
    for (let k = 0; k < 16; k++) {
      const mid = (lo + hi) / 2;
      if (path.shape(a, b, da, db, mid, force) < length) lo = mid;
      else hi = mid;
    }
    points.forEach((p, i) => path.point(i, p));
    let distance = 0;
    for (const [i, p] of points.entries()) {
      if (i) distance += p.distanceTo(points[i - 1]);
      t.subVectors(points[Math.min(steps, i + 1)], points[Math.max(0, i - 1)]).normalize();
      n.crossVectors(up, t).normalize();
      v.crossVectors(t, n);
      for (let j = 0; j <= sides; j++) {
        const index = i * (sides + 1) + j,
          angle = (j * Math.PI * 2) / sides;
        dir.copy(n).multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
        tube.attributes.normal.setXYZ(index, dir.x, dir.y, dir.z);
        tube.attributes.uv.setXY(index, distance, j / sides);
        tube.attributes.position.setXYZ(
          index,
          p.x + radius * dir.x,
          p.y + radius * dir.y,
          p.z + radius * dir.z,
        );
      }
      const height = (p.y - 0.113) / 0.437;
      for (let j = 0; j < 2; j++) {
        const width = (0.32 + 0.31 * height) * (2 * j - 1);
        ribbon.attributes.position.setXYZ(
          i * 2 + j,
          p.x + n.x * width + 0.18 * p.y,
          -0.014,
          p.z + n.z * width - 0.18 * p.y,
        );
        ribbon.attributes.uv.setXY(i * 2 + j, j, 1 - height);
      }
    }
    for (const g of [tube, ribbon]) {
      for (const field of Object.values(g.attributes)) field.needsUpdate = true;
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
  }
  // Give the narrow lead a forgiving hit area on small screens.
  function near(ray: THREE.Ray, tolerance: number) {
    let best = tolerance * tolerance,
      at: number | null = null;
    for (let i = 2; i < steps - 1; i++) {
      const d = ray.distanceSqToPoint(points[i]);
      if (d < best) {
        best = d;
        at = i / steps;
      }
    }
    return at;
  }
  return { mesh, shade, bend, near, slack: (...ends: Ends) => length - path.shape(...ends, minRise) };
}

export function createLayout(
  modules: THREE.Object3D[],
  groups: THREE.Object3D[],
  closed: { position: THREE.Vector3; rotation: THREE.Quaternion }[],
  canvas: HTMLCanvasElement,
  camera: THREE.OrthographicCamera,
  changed: () => void,
  play: Sound,
  reduced: MediaQueryList,
) {
  const index = groups.findIndex((o) => nodeData(o).cable);
  const lead = cable(groups[index] as Part);
  groups[index] = lead.mesh;
  const halves = modules
    .map((body, i) => {
      const sign = nodeData(body).side === "L" ? -1 : 1;
      const width = sign < 0 ? 8.13 : 9.13;
      let socket: THREE.Object3D | undefined;
      body.traverse((o) => {
        if (nodeData(o).name?.endsWith("|  plug")) socket = o;
      });
      const port = socket!.position.clone().add(new THREE.Vector3(0, 0, -0.875));
      const open = body.position.clone(),
        rotation = body.quaternion.clone();
      const tip = new THREE.Vector3(),
        direction = new THREE.Vector3(),
        offset = new THREE.Vector3();
      return { body, sign, port, width, open, rotation, tip, direction, offset, rest: closed[i], extent: 0 };
    })
    .sort((a, b) => a.sign - b.sign);
  const [left, right] = halves;
  let custom = false,
    targetSize = 0,
    extra = 0;
  const ends = (): Ends => [left.tip, right.tip, left.direction, right.direction];
  const push = new THREE.Vector3(),
    kick = new THREE.Vector3();
  let slide: ((now: number) => void) | null = null,
    ring: { start: number; hz: number } | null = null,
    at = 0.5;
  const tension = () => clamp(1 - lead.slack(...ends()) / 5, 0, 1);
  const bend = () => lead.bend(...ends(), push, at);
  function ringOut(hz: number) {
    ring = reduced.matches ? null : { start: performance.now(), hz };
    kick.copy(push);
    if (!ring) {
      push.setScalar(0);
      bend();
    }
    changed();
  }
  function hitCord(ray: THREE.Ray, touch: boolean, hit: THREE.Intersection | undefined) {
    if (hit?.object === lead.mesh) return (Math.floor(hit.faceIndex! / (2 * sides)) + 0.5) / steps;
    if (hit) return null;
    const units = (camera.right - camera.left) / (camera.zoom * canvas.clientWidth);
    return lead.near(ray, Math.max(radius, (touch ? 13 : 6) * units));
  }
  function pluck(e: PointerEvent, where: number) {
    const t = tension(),
      pixel = (camera.right - camera.left) / (camera.zoom * canvas.clientWidth);
    const pan = (2 * e.clientX) / canvas.clientWidth - 1;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const vertical = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    at = where;
    ring = null;
    push.setScalar(0);
    return {
      move(event: PointerEvent) {
        push
          .copy(right)
          .multiplyScalar((event.clientX - e.clientX) * pixel)
          .addScaledVector(vertical, (e.clientY - event.clientY) * pixel);
        push.y = Math.abs(push.y) * 0.65;
        push.clampLength(0, 0.62 - 0.26 * t);
        bend();
        changed();
      },
      finish(commit: boolean) {
        if (!commit) {
          push.setScalar(0);
          bend();
          changed();
          return;
        }
        if (push.length() < 0.05) push.set(where < 0.5 ? -0.23 : 0.23, 0.21, -0.07);
        play.pluck(t, Math.min(1, push.length() * 2), pan);
        ringOut(4.5 + t * 4);
      },
    };
  }
  function pose(amount: number) {
    if (custom) return;
    for (const half of halves) {
      const { body, rest, rotation, open, offset, tip, port, direction } = half;
      body.position.lerpVectors(rest.position, open, amount);
      body.quaternion.slerpQuaternions(rest.rotation, rotation, amount);
      offset.copy(port).applyQuaternion(body.quaternion);
      tip.addVectors(body.position, offset);
      direction.set(0, 0, -1).applyQuaternion(body.quaternion);
      half.extent = (Math.abs(direction.z) * half.width) / 2 + Math.abs(direction.x) * 2.953;
    }
    bend();
  }
  function reset() {
    custom = false;
    extra = targetSize = 0;
    ring = slide = null;
    push.setScalar(0);
    play.slide(0, 0);
  }
  function fit() {
    targetSize = Math.max(
      0,
      ...halves.map((h) =>
        Math.max(Math.abs(h.body.position.x) + h.extent - 10.65, Math.abs(h.body.position.z) - 0.8),
      ),
    );
  }
  function begin(e: PointerEvent, side: Side | null | undefined) {
    const half = halves.find((h) => nodeData(h.body).side === side);
    if (!half) return;
    const other = half === left ? right : left;
    const { body, tip, offset, sign } = half;
    const ray = new THREE.Raycaster(),
      point = new THREE.Vector2(),
      desk = new THREE.Plane(up, 0);
    const bounds = canvas.getBoundingClientRect();
    function onDesk(event: PointerEvent) {
      point.set(
        (2 * (event.clientX - bounds.left)) / bounds.width - 1,
        1 - (2 * (event.clientY - bounds.top)) / bounds.height,
      );
      ray.setFromCamera(point, camera);
      if (Math.abs(ray.ray.direction.y) < 0.15) return null;
      return ray.ray.intersectPlane(desk, new THREE.Vector3());
    }
    const first = onDesk(e);
    if (!first) return;
    if (slide) {
      slide = null;
      fit();
    }
    const grip = first.sub(body.position);
    const min = half.extent + other.extent + 0.22;
    const limitX = (x: number) => clamp(x, half.rest.position.x - 5, half.rest.position.x + 5);
    const nearest = other.body.position.clone();
    nearest.x = limitX(nearest.x + sign * min);
    const velocity = new THREE.Vector3(),
      delta = new THREE.Vector3();
    let previous = e.timeStamp,
      stretch = 0;
    function constrain(p: THREE.Vector3, resist: boolean) {
      const dx = Math.max(sign * (p.x - other.body.position.x), min);
      p.x = limitX(other.body.position.x + sign * dx);
      p.z = clamp(clamp(p.z, other.body.position.z - 3.4, other.body.position.z + 3.4), -3.3, 3.3);
      tip.addVectors(p, offset);
      const slack = lead.slack(...ends());
      if (slack < (resist ? 0.6 : 0)) {
        // Gradually take up the last 0.6 pitch. Project from a reachable
        // point so the half can always slide along the outside of the limit.
        const margin = resist ? 0.052 + 0.548 * Math.exp((slack - 0.6) / 0.548) : 0;
        let lo = 0,
          hi = 1;
        for (let i = 0; i < 14; i++) {
          const mid = (lo + hi) / 2;
          tip.lerpVectors(nearest, p, mid).add(offset);
          if (lead.slack(...ends()) < margin) hi = mid;
          else lo = mid;
        }
        p.lerpVectors(nearest, p, lo);
        tip.addVectors(p, offset);
      }
      if (resist) stretch = clamp((0.55 - slack) / 0.75, 0, 1);
    }
    function place(p: THREE.Vector3) {
      body.position.copy(p);
      body.updateWorldMatrix(true, true);
      bend();
      changed();
    }
    return {
      move(event: PointerEvent) {
        const p = onDesk(event);
        if (!p) return;
        p.sub(grip);
        constrain(p, true);
        const dt = clamp(event.timeStamp - previous || 16, 8, 90);
        previous = event.timeStamp;
        delta.subVectors(p, body.position).multiplyScalar(1000 / dt);
        velocity.lerp(delta, 0.65).clampLength(0, 16);
        custom = true;
        targetSize = extra;
        at = sign < 0 ? 0.35 : 0.65;
        push.copy(velocity).multiplyScalar(reduced.matches ? 0 : -0.019);
        play.slide(clamp(velocity.length() / 12, 0, 1), sign * 0.44);
        ringOut(2.4);
        place(p);
      },
      finish(commit = true) {
        play.slide(0, 0);
        fit();
        if (!commit || reduced.matches || !previous) return;
        const start = performance.now(),
          origin = body.position.clone();
        const glide = velocity.clone().multiplyScalar(0.018 * Math.exp(-Math.max(0, start - previous) / 55));
        if (glide.length() < 0.008 && !stretch) return;
        const p = origin.clone();
        slide = (now) => {
          const t = clamp((now - start) / 210, 0, 1);
          p.copy(origin).addScaledVector(glide, 1 - (1 - t) ** 4);
          p.lerp(nearest, 0.028 * stretch * THREE.MathUtils.smoothstep(t, 0, 0.8));
          constrain(p, false);
          place(p);
          if (t === 1) {
            slide = null;
            fit();
          }
        };
        changed();
      },
    };
  }
  return {
    pose,
    begin,
    reset,
    hitCord,
    pluck,
    shade: lead.shade,
    get moved() {
      return custom;
    },
    get extra() {
      return extra;
    },
    settle(dt: number, reduced: boolean, now: number) {
      if (slide) slide(reduced ? Infinity : now);
      if (ring) {
        const t = Math.max(0, now - ring.start) / 1000;
        if (reduced || t >= 0.5) {
          push.setScalar(0);
          ring = null;
        } else {
          push.copy(kick).multiplyScalar(Math.cos(t * ring.hz * Math.PI * 2) * Math.exp(-9 * t));
          push.y = Math.abs(push.y);
        }
        bend();
        changed();
      }
      if (extra === targetSize) return false;
      const delta = targetSize - extra;
      extra = reduced || Math.abs(delta) < 0.003 ? targetSize : extra + delta * (1 - Math.exp(-dt / 65));
      return true;
    },
  };
}
