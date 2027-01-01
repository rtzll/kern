import test from "node:test";
import assert from "node:assert/strict";
import { Group, Mesh, MeshStandardMaterial } from "three";
import { createEditions } from "./editions.ts";
import { capColours, palettes, secretCodes, type Finish } from "./palettes.ts";
import { materialData, type Key, type Part, type Side } from "./types.ts";
import type { WebGLRenderer, Scene, Camera, Vector2 } from "three";

test("cap and inspection copies keep their legends and restore their original finish", () => {
  const layer = new Group();
  layer.userData = { side: "L", layer: 5 };
  const material = new MeshStandardMaterial({ name: "PBT  /  Chalk" });
  const cap = new Mesh(undefined, material);
  const ribs = new Mesh(undefined, material);
  ribs.name = "Moulding";
  cap.castShadow = true;
  const ink = new MeshStandardMaterial({ name: "Ink  /  Carbon" });
  cap.add(ribs, new Mesh(undefined, ink));
  layer.add(cap);
  const key = { cap, material, label: "X", base: material.color.clone() } as unknown as Key;
  const edition = createEditions([layer], [key]);
  const first = edition.copyCap(key) as Part;
  const chalk = first.material;
  edition.select("CLEAR");
  const clear = cap.material;
  const second = edition.copyCap(key) as Part;
  edition.select("G3");
  assert.notEqual(cap.material, clear);
  assert.ok(cap.material.opacity > clear.opacity);
  const third = edition.copyCap(key) as Part;
  for (const piece of [cap, first, second, third]) {
    assert.ok(piece.material.transparent && piece.material.userData.solid);
    assert.equal(piece.material, (piece.children[0] as Part).material);
    assert.equal((piece.children[1] as Part).material, (cap.children[1] as Part).material);
    assert.deepEqual((piece.children[1] as Part).material.color, ink.color);
    assert.equal(piece.castShadow, false);
  }
  edition.select("CHALK");
  assert.equal(cap.material, material);
  assert.equal(first.material, chalk);
  assert.notEqual(second.material, material);
  for (const piece of [cap, first, second, third]) {
    assert.equal(piece.castShadow, true);
    assert.equal((piece.children[0] as Part).castShadow, false);
    assert.equal(piece.renderOrder, 0);
    assert.equal(piece.material.transparent, false);
  }
  edition.select("G3");
  edition.select("CLEAR");
  assert.equal(cap.material, clear);
  edition.select("SNES");
  const plastic = cap.material;
  const fourth = edition.copyCap(key) as Part;
  for (const code of ["XMAS", "GOLD", "CLEAR", "G3", ...secretCodes, "GOLD", "SNES", "CHALK"] as Finish[]) {
    edition.select(code);
    for (const piece of [first, second, third, fourth]) {
      assert.equal(piece.material, (piece.children[0] as Part).material);
      assert.deepEqual(piece.material.color, cap.material.color);
      assert.equal((piece.children[1] as Part).material, (cap.children[1] as Part).material);
    }
    if (code === "GOLD") assert.ok(cap.material.metalness > 0.7);
    if (code === "XMAS") assert.equal((cap.children[1] as Part).material.color.getHex(), 0xa82139);
    if (code === "SNES") {
      assert.equal(cap.material, plastic);
      assert.equal(materialData(cap.material).base!.getHex(), 0x3664bd);
    }
  }
  assert.equal(cap.material, material);
  assert.deepEqual((cap.children[1] as Part).material.color, ink.color);
});

test("palette accents follow the printed keys and side of each thumb bar", () => {
  const material = { name: "PBT  /  Chalk" };
  const face = (code: Finish, label: string, side?: Side) =>
    capColours(palettes[code], { label, side, material })[0];
  assert.deepEqual(
    Array.from("XYAB", (k) => face("SNES", k)),
    [0x3664bd, 0x199564, 0xdf423b, 0xffc331],
  );
  assert.deepEqual(
    Array.from("CMYK", (k) => face("CMYK", k)),
    [0x00a9d8, 0xdd1779, 0xffda05, 0x151719],
  );
  for (const key of "HJKL") assert.equal(face("VIM", key), 0x29945a);
  assert.equal(face("PANDA", "space", "L"), palettes.PANDA.mods);
  assert.equal(face("PANDA", "space", "R"), palettes.PANDA.caps);
});

test("only Bondi renders a second pass and restores the inspection target and visibility", () => {
  const layer = new Group();
  layer.userData = { side: "R", layer: 5 };
  const cap = new Mesh(undefined, new MeshStandardMaterial({ name: "PBT  /  Pebble" }));
  const hidden = cap.clone();
  hidden.visible = false;
  layer.add(cap, hidden);
  const edition = createEditions(
    [layer],
    [cap, hidden].map((cap) => ({ cap, material: cap.material }) as unknown as Key),
  );
  const inspection = {},
    passes: string[] = [];
  let target = inspection;
  const renderer = {
    extensions: { has: () => true },
    getRenderTarget: () => target,
    setRenderTarget: (value: object) => {
      target = value;
    },
    getDrawingBufferSize: (size: Vector2) => size.set(400, 200),
    render() {
      assert.equal(hidden.visible, false);
      assert.equal(cap.visible, target === inspection);
      passes.push(target === inspection ? "full" : "interior");
    },
  };
  for (const code of ["CHALK", "G3", "CLEAR", "G3", "G3", "GOLD", "CHALK"] as Finish[]) {
    edition.select(code);
    passes.length = 0;
    edition.renderScene(renderer as unknown as WebGLRenderer, {} as Scene, {} as Camera);
    assert.deepEqual(passes, code === "G3" ? ["interior", "full"] : ["full"]);
    assert.equal(target, inspection);
  }
});
