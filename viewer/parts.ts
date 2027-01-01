import { MathUtils, Vector3, type Object3D, type OrthographicCamera } from "three";
import type { Key, Part, Stage } from "./types.ts";
import type { Sound } from "./sound.ts";

const { clamp, smoothstep } = MathUtils;
const tau = 2 * Math.PI;

// Blender batches each half's stabilizers by material. Within a batch
// each row belongs to one wide key. Both posts ride the stem; the wire
// and sockets stay in place until the whole switch is lifted out.
// The vertex order of each batch doubles as its hit map.
export function stabilizers(group: Object3D, keys: Key[], hits: Map<Object3D, Key[]>) {
  const rows = new Map(keys.filter((k) => k.width > 1.8).map((k) => [Math.round(k.home.z), k]));
  for (const part of group.children as Part[]) {
    const slides = /^(PBT|Switch)/.test(part.material.name);
    const geometry = part.geometry,
      pos = geometry.attributes.position;
    const rest = Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i));
    const owners = Array.from(rest, (_, i) => rows.get(Math.round(pos.getZ(i)))!);
    hits.set(part, owners);
    for (const key of rows.values()) {
      const indices: number[] = [];
      for (let i = 0; i < pos.count; i++) if (owners[i] === key) indices.push(i);
      let previous = 0;
      (key.supports ??= []).push((lift: number, travel: number) => {
        const height = lift - (slides ? travel : 0);
        if (height === previous) return;
        previous = height;
        for (const i of indices) pos.setY(i, rest[i] + height);
        pos.needsUpdate = true;
        geometry.boundingBox = geometry.boundingSphere = null;
      });
    }
  }
}

export function positionStem(key: Key) {
  const travel = 0.132 * key.depth;
  key.stem.instanceMatrix.array[key.index * 16 + 13] = key.offset - travel;
  key.stem.instanceMatrix.needsUpdate = true;
  if (key.supports) for (const move of key.supports) move(key.offset, travel);
}

// Evaluate the whole assembly from a single slider position, including the
// little release at the friction fit. Reversing never starts a second timeline.
function release(p: number, delay: number) {
  const u = clamp((p - delay) / (1 - delay), 0, 1);
  return 0.025 * smoothstep(u, 0, 0.14) + 0.13 * smoothstep(u, 0.14, 0.245) + 0.845 * smoothstep(u, 0.16, 1);
}
export function separate(keys: Key[], amount: number, stages: Stage[], reduced: boolean) {
  const caps = stages[3],
    switches = stages[2];
  const phase = (s: Stage) => clamp((amount - s.start) / (s.end - s.start), 0, 1);
  const a = phase(caps),
    b = phase(switches);
  for (const key of keys) {
    const { home, id, side } = key;
    const variation = Math.sin(id * 45.9 + (side === "L" ? 0 : 1.75));
    const row = (home.z + 2) / 4;
    const delay = 0.025 + 0.31 * row + 0.042 * (1 + variation);
    const released = reduced ? smoothstep(a, 0, 1) : release(a, delay);
    const free = reduced ? smoothstep(b, 0, 1) : release(b, 0.44 - delay);
    key.lift = (released - smoothstep(a, 0, 1)) * caps.gap;
    key.tilt = reduced || released === 1 ? 0 : Math.sin(released * Math.PI) * variation * 0.059;
    key.detached = released > 0.38;
    if (!key.detached || reduced) key.spin = null;
    key.offset = (free - smoothstep(b, 0, 1)) * switches.gap;
    // Keep the rest-position picking proxies aligned with the actual batches.
    key.socket.position.y = key.offset;
    key.socket.updateMatrix();
    positionStem(key);
    for (const batch of key.batches)
      if (batch !== key.stem) {
        batch.instanceMatrix.array[key.index * 16 + 13] = key.offset;
        batch.instanceMatrix.needsUpdate = true;
      }
  }
  // Instance bounds are cached by Three. A stagger can extend past the layer.
  for (const k of keys) if (!k.index) for (const batch of k.batches) batch.computeBoundingSphere();
}

// The cap geometry is authored at its assembled height. Rotate it around its
// own centre and lift it clear of its neighbours before exposing the moulding.
const pivot = new Vector3();
export function positionCap(key: Key, now: number) {
  const { cap, spin, tilt, capDepth } = key;
  let turn = 0,
    clearance = 0;
  if (spin) {
    if (spin.end != null) {
      const t = clamp((now - spin.time!) / spin.duration!, 0, 1);
      spin.angle = spin.from! + (spin.end - spin.from!) * (1 - (1 - t) ** 3);
      if (t === 1) key.spin = null;
    }
    if (key.spin) {
      const nearest = tau * Math.round(spin.angle / tau);
      const rotation = spin.angle - nearest;
      clearance = 1.04 * smoothstep(Math.abs(rotation), 0, 0.68);
      turn = nearest + rotation * smoothstep(Math.abs(rotation), 0.46, 0.92);
    }
  }
  cap.rotation.set(turn + tilt, (tilt * 0.3) / key.width, (tilt * 0.38) / key.width);
  const y = key.center;
  pivot.set(0, y, 0).applyQuaternion(cap.quaternion);
  cap.position.set(
    key.home.x - pivot.x,
    key.lift + clearance + y - pivot.y - 0.132 * capDepth,
    key.home.z - pivot.z,
  );
  return !!spin;
}

export function flick(
  key: Key,
  e: PointerEvent,
  camera: OrthographicCamera,
  canvas: HTMLCanvasElement,
  changed: () => void,
  play: Sound,
) {
  const scale = Math.max(42, (canvas.clientWidth * camera.zoom) / (camera.right - camera.left));
  const turn = key.spin?.angle || 0;
  let lastTime = e.timeStamp,
    last = turn,
    velocity = 0,
    axis: "x" | "y" | undefined;
  return {
    move(event: PointerEvent) {
      const dx = event.clientX - e.clientX,
        dy = event.clientY - e.clientY;
      axis ??= Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      const angle = turn + ((axis === "x" ? dx : dy) * Math.PI) / scale;
      velocity = clamp((angle - last) / Math.max(8, event.timeStamp - lastTime), -0.035, 0.035);
      last = angle;
      lastTime = event.timeStamp;
      key.spin = { angle };
      changed();
    },
    finish(commit: boolean) {
      if (!key.spin) return;
      if (!commit) {
        key.spin = null;
        changed();
        return;
      }
      const time = performance.now();
      const speed = velocity * Math.exp(-Math.max(0, time - lastTime) / 85);
      let end = Math.round((last + speed * 120) / tau) * tau;
      if (Math.abs(speed) > 0.01 && Math.abs(last) < Math.PI) end = Math.sign(speed) * tau;
      key.spin = { angle: last, from: last, end, time, duration: clamp(Math.abs(end - last) * 95, 180, 620) };
      play.spin((2 * e.clientX) / canvas.clientWidth - 1);
      changed();
    },
  };
}
