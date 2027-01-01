import test from "node:test";
import assert from "node:assert/strict";
import { Group } from "three";
import { keyCode, keyInput, legends, type KeyPress } from "./input.ts";
import { secretCodes } from "./palettes.ts";
import { readFileSync } from "node:fs";
import { duration, score } from "./demo/score.ts";

type Bound = { label: string; code: string; side: string; alternate?: boolean };
function keyboard(discover?: (code: string) => void) {
  const bindings = new Map<string, Bound[]>(),
    active: Bound[] = [];
  function add(label: string, side = "L") {
    const code = keyCode(label, side);
    if (!bindings.has(code)) bindings.set(code, []);
    bindings.get(code)!.push({ label, code, side });
  }
  for (const label of [
    ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890-=[]\\;',./"),
    "return",
    "Esc",
    "Caps",
    "Tab",
    "back",
    "Fn",
  ])
    add(label);
  for (const label of ["shift", "Ctrl", "Opt", "Cmd", "space"]) {
    add(label);
    add(label, "R");
  }
  const input = keyInput(
    bindings,
    (match, alternate) => {
      for (const key of match) active.push({ ...key, alternate });
    },
    (match) => {
      for (const key of match) {
        const i = active.findIndex((k) => key.code === k.code && key.side === k.side);
        assert.notEqual(i, -1);
        active.splice(i, 1);
      }
    },
    discover,
  );
  return { ...input, bindings, active, codes: () => active.map((k) => k.code) };
}

test("finish commands work across mixed taps, shifted keys and repeats", () => {
  let changes = 0;
  const { down, up, tap, codes } = keyboard(() => changes++);
  for (const key of "clear") {
    down({ key });
    down({ key, repeat: true });
    up({ key });
  }
  assert.equal(changes, 1);
  tap("C");
  tap("C");
  tap("L");
  down({ code: "ShiftRight", key: "Shift" });
  down({ code: "KeyE", key: "E", shiftKey: true });
  up({ code: "KeyE" });
  up({ code: "ShiftRight" });
  tap("A");
  down({ code: "KeyR" });
  assert.deepEqual(codes(), ["KeyR"]);
  assert.equal(changes, 2);
  up({ code: "KeyR" });
  assert.deepEqual(codes(), []);
});

test("interruptions, shortcuts and blur break the finish sequence", () => {
  const { down, up, tap, cancel } = keyboard(() => assert.fail("unexpected finish change"));
  for (const event of [
    { key: "x" },
    { key: "ArrowRight" },
    { key: "a", ctrlKey: true },
    { key: "a", altKey: true },
    { key: "a", metaKey: true },
    null,
  ]) {
    for (const letter of "CLE") tap(letter);
    if (event) {
      down(event);
      up(event);
    } else cancel();
    if (event?.key !== "a") tap("A");
    tap("R");
  }
});

test("G3 selects Bondi independently, including taps, uppercase and keypad input", () => {
  const changes: string[] = [];
  const { down, up, tap, cancel } = keyboard((name) => changes.push(name));
  const hit = (event: KeyPress) => {
    down(event);
    down({ ...event, repeat: true });
    up(event);
  };
  hit({ key: "g", code: "KeyG" });
  hit({ key: "3", code: "Digit3" });
  hit({ key: "G", code: "KeyG", shiftKey: true });
  hit({ code: "Numpad3" });
  for (const key of "KEG3GCLEAR") tap(key);
  tap("g");
  hit({ code: "Digit3" });
  assert.deepEqual(changes, ["G3", "G3", "G3", "CLEAR", "G3"]);
  for (const event of [
    { code: "Digit3", key: "#", shiftKey: true },
    { code: "Digit3", shiftKey: true },
    { key: "3", ctrlKey: true },
    { key: "3", metaKey: true },
    { key: "3", altKey: true },
    { key: "x" },
    null,
  ]) {
    tap("G");
    if (event) hit(event);
    else cancel();
    tap("3");
  }
  assert.equal(changes.length, 5);
});

test("KERN restores the original finish and CHALK cannot trigger HAL", () => {
  const changes: string[] = [];
  const { tap, down, up } = keyboard((code) => changes.push(code));
  for (const key of "chalk CHALK cHaLk ") tap(key);
  assert.deepEqual(changes, []);
  for (const key of "halKeRn") tap(key);
  tap("K");
  down({ code: "KeyE" });
  up({ code: "KeyE" });
  tap("r");
  tap("n");
  assert.deepEqual(changes, ["HAL", "KERN", "KERN"]);
});

test("nine distinct codes and no typed reward or legacy commands", () => {
  const changes: string[] = [];
  const { tap } = keyboard((code) => changes.push(code));
  assert.equal(secretCodes.length, 9);
  for (const key of "G4 GOLD RESET CLCMYK CMCLEAR ") tap(key);
  assert.deepEqual(changes, ["CMYK", "CLEAR"]);
  changes.length = 0;
  for (const key of secretCodes.join("").toLowerCase()) tap(key);
  assert.deepEqual(changes, secretCodes);
});

test("both Shift keys work independently with all 20 symbol pairs", () => {
  const { down, up, codes, active } = keyboard();
  for (const side of ["ShiftLeft", "ShiftRight"]) {
    down({ code: side, key: "Shift", shiftKey: true });
    for (const label of "1234567890-=[]\\;',./") {
      const code = keyCode(label);
      down({ code, shiftKey: true });
      down({ code, shiftKey: true, repeat: true });
      assert.deepEqual(codes(), [side, code]);
      assert.ok(active[1].alternate);
      up({ code, shiftKey: true });
      assert.deepEqual(codes(), [side]);
    }
    up({ code: side });
    assert.deepEqual(codes(), []);
  }
});

test("missing Shift keydown, key-only input and release in either order", () => {
  const { down, up, codes, active } = keyboard();
  // An embedded browser can report "/" with the flag set on both events,
  // without sending a separate Shift event or any physical code.
  const embedded = { code: "", key: "/", shiftKey: true };
  down(embedded);
  assert.deepEqual(codes(), ["ShiftLeft", "Slash"]);
  assert.ok(active[1].alternate);
  up(embedded);
  assert.deepEqual(codes(), []);
  for (const event of [{ code: "Slash", shiftKey: true }, { key: "?" }, { key: "?", code: "Unidentified" }]) {
    down(event);
    assert.deepEqual(codes(), ["ShiftLeft", "Slash"]);
    assert.ok(active[1].alternate);
    up({ key: "/" });
    assert.deepEqual(codes(), []);
  }
  down({ key: "Shift", location: 2 });
  down({ key: "?", shiftKey: true });
  assert.deepEqual(codes(), ["ShiftRight", "Slash"]);
  up({ key: "Shift", location: 2 });
  assert.ok(active[0].alternate);
  up({ key: "/" });
  down({ key: "/" });
  assert.deepEqual(codes(), ["Slash"]);
  assert.equal(active[0].alternate, false);
});

test("shortcuts pass through, Command cleans up missing keyups, blur clears all holds", () => {
  const { down, up, codes, cancel } = keyboard();
  for (const [code, flag] of [
    ["ControlLeft", "ctrlKey"],
    ["AltRight", "altKey"],
    ["MetaRight", "metaKey"],
  ]) {
    down({ code, [flag]: true });
    down({ code: "KeyK", [flag]: true });
    down({ code: "Backspace", [flag]: true, preventDefault: () => assert.fail("blocked a shortcut") });
    assert.deepEqual(codes(), [code, "KeyK", "Backspace"]);
    if (code !== "MetaRight") {
      up({ code: "Backspace", [flag]: true });
      up({ code: "KeyK", [flag]: true });
    }
    up({ code });
    assert.deepEqual(codes(), []);
  }
  down({ code: "KeyA", metaKey: true, shiftKey: true });
  assert.deepEqual(codes(), ["ShiftLeft", "MetaLeft", "KeyA"]);
  cancel();
  assert.deepEqual(codes(), []);
});

test("all 62 keys, the shared thumb bars and equivalent keypad keys", () => {
  const { bindings, down, up, codes, active } = keyboard();
  assert.equal(bindings.size, 61);
  for (const code of bindings.keys()) {
    down({ code, preventDefault() {} });
    assert.deepEqual(codes(), code === "Space" ? ["Space", "Space"] : [code]);
    up({ code });
    assert.deepEqual(codes(), []);
  }
  down({ code: "NumpadAdd" });
  assert.deepEqual(codes(), ["Equal"]);
  assert.ok(active[0].alternate);
  up({ code: "NumpadAdd" });
  down({ code: "Digit4" });
  down({ code: "Numpad4" });
  up({ code: "Digit4" });
  assert.deepEqual(codes(), ["Digit4"]);
  up({ code: "Numpad4" });
  down({ code: "NumpadEnter" });
  assert.deepEqual(codes(), ["Enter"]);
});

test("the film types its message on the physical layout and releases every key", () => {
  const { active, down, up } = keyboard();
  const printed: Record<string, string> = { "1": "!", ";": ":", "0": ")", space: " ", return: "\n" };
  let shift = false,
    text = "",
    last = 0;
  for (const event of score()) {
    const { type, key, code, at } = event;
    assert.ok(at >= last && at < duration);
    last = at;
    const press = type === "keydown";
    if (key === "Shift") shift = press;
    const e = { ...event, shiftKey: shift, preventDefault() {} };
    if (!press) {
      up(e);
      continue;
    }
    assert.ok(!active.some((k) => k.code === code));
    down(e);
    const struck = active.filter((k) => k.code === code);
    assert.equal(struck.length, code === "Space" ? 2 : 1);
    if (key === "Shift") continue;
    const { label, alternate } = struck[0];
    if (/^[A-Z]$/.test(label)) text += alternate ? label : label.toLowerCase();
    else {
      assert.equal(alternate, ["1", "0", ";"].includes(label));
      text += printed[label] ?? label;
    }
  }
  assert.equal(text, "Hey there! I just wanted to show off my keyboard. It still works :)\n");
  assert.deepEqual(active, []);
});

test("every physical binding has a separate, trimmed press and release", () => {
  const { bindings } = keyboard();
  const codes: string[] = JSON.parse(readFileSync(new URL("./audio/keys.json", import.meta.url), "utf8"));
  assert.deepEqual([...codes].sort(), [...bindings.keys()].sort());
  const wav = readFileSync(new URL("./audio/mx-brown.wav", import.meta.url));
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
  const data = wav.subarray(wav.indexOf("data") + 8);
  const length = wav.readUInt32LE(24) * 0.064 * 2;
  assert.equal(data.length, codes.length * 2 * length);
  for (let i = 0; i < codes.length * 2; i++) {
    const clip = data.subarray(i * length, (i + 1) * length);
    assert.ok(Math.abs(clip.readInt16LE(0)) <= 1 && Math.abs(clip.readInt16LE(length - 2)) <= 1);
    let peak = 0;
    for (let j = 0; j < length; j += 2) peak = Math.max(peak, Math.abs(clip.readInt16LE(j)));
    assert.ok(peak > 4000 && peak < 32767, codes[Math.floor(i / 2)]);
    if (i % 2) assert.ok(!clip.equals(data.subarray((i - 1) * length, i * length)));
  }
});

test("the selected print is enlarged on both the cap and the cutaway copy", () => {
  const cap = new Group();
  for (const [symbol, x] of [
    ["?", 0.129],
    ["/", -0.122],
  ] as const) {
    const glyph = new Group();
    glyph.userData.name = "R  /  Print  /  " + symbol;
    glyph.position.set(x, 1.061, -0.012);
    cap.add(glyph);
  }
  const show = legends(cap, "/");
  show!(cap, true, true);
  for (const target of [cap, cap.clone()]) {
    const [question, slash] = target.children;
    assert.ok(question.visible && !slash.visible && question.scale.x > 2);
    assert.equal(question.position.x, 0);
    show!(target, true, false);
    assert.ok(slash.visible && !question.visible);
    show!(target, false, false);
    assert.ok(question.visible && slash.visible);
    assert.equal(question.position.x, 0.129);
    assert.equal(slash.position.x, -0.122);
    assert.equal(question.scale.x, 1);
  }
});
