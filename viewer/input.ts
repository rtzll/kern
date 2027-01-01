import type { Object3D } from "three";
import { secretCodes, type Finish } from "./palettes.ts";
import { nodeData, type Legend } from "./types.ts";

/** The parts of a KeyboardEvent the layout needs. Some hosts omit most of them. */
export type KeyPress = Partial<
  Pick<
    KeyboardEvent,
    | "code"
    | "key"
    | "location"
    | "repeat"
    | "shiftKey"
    | "ctrlKey"
    | "altKey"
    | "metaKey"
    | "target"
    | "preventDefault"
  >
>;
export type Command = Finish | "KERN" | "RESET";

// Physical positions on the Kern layout. The two thumb bars share Space.
const punctuation = [
  "Minus",
  "Equal",
  "BracketLeft",
  "BracketRight",
  "Backslash",
  "Semicolon",
  "Quote",
  "Comma",
  "Period",
  "Slash",
];
const symbols = "-=[]\\;',./";
const shifted = new Map(
  Array.from("1234567890" + symbols, (c, i) => [c, '!@#$%^&*()_+{}|:"<>?'[i]] as const),
);
const plain = new Map([...shifted].map(([a, b]) => [b, a]));
const modifiers = { Shift: "shiftKey", Control: "ctrlKey", Alt: "altKey", Meta: "metaKey" } as const;
type Modifier = keyof typeof modifiers;
const keypad: Record<string, string> = {
  NumpadDivide: "/",
  NumpadMultiply: "*",
  NumpadSubtract: "-",
  NumpadAdd: "+",
  NumpadDecimal: ".",
  NumpadComma: ",",
  NumpadEqual: "=",
  NumpadEnter: "Enter",
};

export function keyCode(label: string, side?: string) {
  if (/^[A-Z]$/.test(label)) return "Key" + label;
  if (/^\d$/.test(label)) return "Digit" + label;
  if (symbols.includes(label)) return punctuation[symbols.indexOf(label)];
  const mod = ({ shift: "Shift", Ctrl: "Control", Opt: "Alt", Cmd: "Meta" } as Record<string, string>)[label];
  if (mod) return mod + (side === "L" ? "Left" : "Right");
  return (
    (
      { Esc: "Escape", Caps: "CapsLock", back: "Backspace", return: "Enter", space: "Space" } as Record<
        string,
        string
      >
    )[label] || label
  );
}

function identify(e: KeyPress) {
  const raw = e.code && e.code !== "Unidentified" ? e.code : "";
  const key = keypad[raw] ?? (/^Numpad\d$/.test(raw) ? raw.at(-1)! : e.key);
  let code = raw.replace(/^OS(Left|Right)$/, "Meta$1");
  if (!code || /^(Numpad|Intl)/.test(code) || key === "Fn") {
    // Some hosts give us just a character, even for shifted punctuation.
    code =
      key === " "
        ? "Space"
        : key?.length === 1
          ? keyCode(plain.get(key) || key.toUpperCase(), "L")
          : (key ?? "");
  }
  if (code === "AltGraph") code = "AltRight";
  if (code === "OS") code = "Meta";
  if (Object.hasOwn(modifiers, code)) code += e.location === 2 ? "Right" : "Left";
  // Keep the keypad and the main array independent, including on keyup
  // after a modifier changes the character reported by the keyboard.
  const id = /^(Numpad|Intl)/.test(raw) ? raw : code;
  return { id, code, key };
}

// Keep the choice of legend for the whole keystroke, even when Shift is
// released first. The original, smaller pair returns when the cap settles.
export function legends(cap: Object3D, label: string): Legend | undefined {
  if (!shifted.has(label)) return;
  const pair = [label, shifted.get(label)].map((glyph, i) => {
    const index = cap.children.findIndex((o) => nodeData(o).name?.endsWith("Print  /  " + glyph));
    const { position, scale } = cap.children[index];
    return { index, position: position.clone(), scale: scale.clone(), size: i ? 2.45 : 1.76 };
  });
  return (target, pressed, alternate) => {
    for (const [i, { index, position, scale, size }] of pair.entries()) {
      const ink = target.children[index];
      ink.visible = !pressed || i === Number(alternate);
      if (pressed) ink.position.set(0, position.y, -0.006);
      else ink.position.copy(position);
      ink.scale.copy(scale);
      if (pressed) ink.scale.multiplyScalar(size);
    }
  };
}

const commands = new Set<string>([...secretCodes, "KERN"]);
// The standalone build and the offline film omit development shortcuts.
// Also refuse them if a development copy is accidentally hosted publicly.
if (
  typeof DEV_SHORTCUTS !== "undefined" &&
  DEV_SHORTCUTS &&
  (["file:", "oc-preview:"].includes(location.protocol) ||
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname))
) {
  commands.add("RESET");
  commands.add("GOLD");
}
// Keep the longest matching prefix for shared starts and restarts ("CCLEAR").
// Reserve CHAL so typing the retired word CHALK cannot trigger HAL.
const prefixes = new Set(["CH", "CHA", "CHAL"]);
for (const code of commands) for (let i = 1; i <= code.length; i++) prefixes.add(code.slice(0, i));

export function keyInput<K extends { label: string }>(
  bindings: Map<string, K[]>,
  press: (match: K[], alternate: boolean, implied?: boolean) => void,
  release: (match: K[], audible: boolean) => void,
  discover?: (code: Command) => void,
) {
  const held = new Map<string, { match: K[]; command: boolean | undefined }>(),
    implied = new Set<Modifier>();
  let prefix = "",
    wordUntil = 0;
  function tap(label: string | null | undefined) {
    const letter = label?.toUpperCase();
    if (letter === "SHIFT") return;
    prefix = letter?.length === 1 ? prefix + letter : "";
    while (prefix && !prefixes.has(prefix)) prefix = prefix.slice(1);
    if (typeof DEV_SHORTCUTS !== "undefined" && DEV_SHORTCUTS) {
      // Avoid matching the end of "preset" during development.
      const now = performance.now();
      if (prefix === "R" && now < wordUntil) prefix = "";
      wordUntil = /^[A-Z0-9]$/.test(letter ?? "") && !commands.has(prefix) ? now + 850 : 0;
    }
    if (!commands.has(prefix)) return;
    const code = prefix as Command;
    prefix = "";
    discover?.(code);
  }
  const sided = (code: string) => /^(Shift|Control|Alt|Meta)(Left|Right)$/.test(code);
  const has = (mod: Modifier) => held.has(mod + "Left") || held.has(mod + "Right");
  function lift(id: string, audible = true) {
    const item = held.get(id);
    if (!item) return;
    held.delete(id);
    release(item.match, audible);
  }
  function dropModifier(mod: Modifier) {
    if (implied.delete(mod)) release(bindings.get(mod + "Left")!, true);
  }
  function down(e: KeyPress) {
    const { id, code, key } = identify(e);
    const match = bindings.get(code);
    if (
      !match ||
      ((code === "Enter" || code === "Space") &&
        (e.target as Element | null | undefined)?.closest?.("button,a"))
    ) {
      tap(null);
      return;
    }
    if ((code === "Space" || code === "Backspace") && !e.metaKey && !e.ctrlKey && !e.altKey)
      e.preventDefault!();
    if (e.repeat || held.has(id)) return;
    const numpad = id.startsWith("Numpad");
    const symbol = shifted.get(match[0].label);
    const upper = !!symbol && symbol === key;
    // A modifier may have gone down before this page got focus. Use its
    // flag until we see a real sided event or the chord ends.
    for (const [mod, flag] of Object.entries(modifiers) as [Modifier, (typeof modifiers)[Modifier]][]) {
      const needed = e[flag] || (mod === "Shift" && upper && !numpad && !e.altKey);
      if (!needed || code.startsWith(mod)) dropModifier(mod);
      else if (!has(mod) && !implied.has(mod)) {
        implied.add(mod);
        press(bindings.get(mod + "Left")!, false, true);
      }
    }
    held.set(id, { match, command: e.metaKey && !sided(code) });
    const alternate = upper || (!numpad && (e.shiftKey || has("Shift")));
    press(match, alternate);
    tap(e.ctrlKey || e.metaKey || e.altKey ? null : key || (alternate && symbol) || match[0].label);
  }
  function up(e: KeyPress) {
    const { id, code } = identify(e);
    lift(id);
    // macOS may consume the letter's keyup during a Command shortcut.
    if (code.startsWith("Meta") && !has("Meta")) {
      for (const [source, item] of held) if (item.command) lift(source);
    }
    for (const mod of implied)
      if (!e[modifiers[mod]] || code.startsWith(mod) || !held.size) dropModifier(mod);
  }
  function cancel() {
    tap(null);
    for (const id of held.keys()) lift(id, false);
    for (const mod of implied) release(bindings.get(mod + "Left")!, false);
    implied.clear();
  }
  return { down, up, cancel, tap };
}
