import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { startStroke, stroke, contactSensor } from "./stroke.ts";
import { plateFlex } from "./signal.ts";
import { stabilizers, positionStem } from "./parts.ts";
import type { Key, Stroke } from "./types.ts";

const resting = (held: number) => ({ held }) as Stroke;

test("cap, stem, contacts, registration and release at every slider position", () => {
  for (let i = 0; i <= 100; i++) {
    const key = resting(0);
    startStroke(key, 0, i / 100, false);
    const { lag, contactAt, debounce, bottomAt, until, pace } = key;
    assert.ok(contactAt + debounce < bottomAt && bottomAt < until);
    stroke(key, 0, false);
    assert.ok(key.press > 0 && !key.contact && !key.registered);
    if (!i) assert.equal(key.capDepth, key.depth);
    else assert.ok(key.capDepth > key.depth);
    stroke(key, lag + 10 * pace, false);
    assert.ok(key.depth > 0 && key.depth < 0.61 && !key.contact);
    stroke(key, contactAt + 1, false);
    assert.ok(key.contact && !key.registered && key.light === 0);
    stroke(key, contactAt + debounce + 1, false);
    assert.ok(key.registered && key.light > 0 && key.depth < 1);
    stroke(key, bottomAt + 1, false);
    assert.ok(key.depth === 1 && key.force > 0);
    stroke(key, until + 29 * pace, false);
    assert.ok(key.depth < 0.5 && !key.contact && key.registered);
    assert.equal(stroke(key, until + 400, false), false);
    for (const field of ["depth", "capDepth", "light", "pads", "press", "force"] as const)
      assert.equal(key[field], 0);
    assert.equal(key.registered, false);
  }
});

test("holding a chord settles independently; a re-strike starts immediately", () => {
  const left = resting(1),
    right = resting(1);
  startStroke(left, 0, 1, false);
  startStroke(right, 45, 1, false);
  for (const key of [left, right]) stroke(key, 105, false);
  assert.ok(left.contact && !right.contact);
  assert.equal(stroke(right, 610, false), false);
  assert.ok(right.contact && right.registered && right.light > 0);
  startStroke(left, 610, 1, false);
  stroke(left, 611, false);
  assert.ok(left.press > 0 && !left.registered && left.light === 0 && right.registered);
});

test("the leaf has hysteresis and a brief contact bounce cannot register", () => {
  const { sample } = contactSensor();
  assert.equal(sample(0.59, 0, false).closed, false);
  assert.equal(sample(0.61, 10, false).pending, true);
  assert.equal(sample(0.49, 18, false).pending, false);
  assert.equal(sample(0.56, 70, false).registered, false);
  assert.equal(sample(0.72, 80, false).snapped, true);
  assert.equal(sample(0.56, 113, false).registered, false);
  assert.equal(sample(0.56, 114, false).registered, true);
  assert.equal(sample(0.5, 120, false).closed, false);
  assert.equal(sample(0.51, 155, false).registered, false);
});

test("reduced motion gives an immediate, stationary indication", () => {
  const key = resting(0);
  startStroke(key, 0, 1, true);
  stroke(key, 10, true);
  assert.ok(key.contact && key.registered && key.light === 1);
  assert.ok(!key.depth && !key.capDepth && !key.force);
  assert.equal(stroke(key, 101, true), false);
  assert.ok(!key.light && !key.registered);
});

test("plate deformation preserves interleaved normals and returns exactly to rest", () => {
  const geometry = new THREE.BufferGeometry(),
    material = new THREE.MeshStandardMaterial();
  material.name = "Titanium";
  const rest = new Float32Array([
    0.376, 0.778, 0.36, 0, 1, 0, 0.38, 0.693, 0.36, 0, -1, 0, 3, 0.778, 0.3, 0, 1, 0,
  ]);
  const data = new THREE.InterleavedBuffer(rest.slice(), 6);
  geometry.setAttribute("position", new THREE.InterleavedBufferAttribute(data, 3, 0));
  const key = { home: { x: 0, z: 0 }, force: 1, contact: true } as Key;
  const flex = plateFlex(new THREE.Mesh(geometry, material), [key, key]);
  flex(1, false);
  for (let i = 0; i < rest.length; i++) {
    if (i === 1 || i === 7) assert.ok(Math.abs(rest[i] - data.array[i] - 0.046) < 1e-6);
    else assert.equal(data.array[i], rest[i]);
  }
  flex(1, true);
  assert.deepEqual(data.array, rest);
  assert.ok(geometry.attributes.color.getX(0) > 1);
  key.force = 0;
  flex(1, false);
  assert.equal(geometry.attributes.color.getX(0), 1);
});

test("wide-key stabilizers follow their own stem and lift with the switch", () => {
  const keys = [0, 1, 2].map((z) => ({
    home: { z },
    width: z === 2 ? 3.383 : 2.133,
    depth: 0,
    offset: 0,
    index: 0,
    stem: { instanceMatrix: { array: new Float32Array(16) } },
  })) as unknown as Key[];
  const group = new THREE.Group(),
    hits = new Map<THREE.Object3D, Key[]>();
  for (const name of ["Socket", "Aluminium", "Switch", "PBT"]) {
    const part = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ name }));
    const vertices = keys.flatMap(({ home: { z } }) => [-0.625, 0.9284, z - 0.11, 0.625, 0.9284, z + 0.11]);
    part.geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    group.add(part);
  }
  stabilizers(group, keys, hits);
  const shift = keys[1];
  for (const [offset, depth] of [
    [0, 1],
    [0.35, 0.8],
    [-0.2, 0],
    [0, 0],
  ]) {
    Object.assign(shift, { offset, depth });
    positionStem(shift);
    for (const part of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      const sliding = ["Switch", "PBT"].includes(part.material.name);
      const pos = part.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const key = keys[Math.floor(i / 2)];
        assert.equal(hits.get(part)![i], key);
        const movement = sliding ? key.stem.instanceMatrix.array[13] : key.offset;
        assert.ok(Math.abs(pos.getY(i) - movement - 0.9284) < 1e-6);
      }
    }
  }
});
