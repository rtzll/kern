import type { Material } from "three";
import type { Side } from "./types.ts";

/** A face colour, optionally with its print. */
type Cap = [face: number, ink: number];

export interface Palette {
  name: string;
  stamp: string;
  mark?: number;
  body?: number;
  bottom?: number;
  cord?: number;
  caps?: number;
  mods?: number;
  enter?: number;
  ink?: number;
  modInk?: number;
  enterInk?: number;
  keys?: Record<string, Cap>;
  letters?: Record<string, number>;
  bars?: Record<Side, number>;
}

// sRGB before the studio lighting and tone mapping. Chalk keeps the GLB
// materials; Clear and Bondi use their own translucent mouldings.
const finishes = {
  CHALK: { name: "Kern", stamp: "KERN   •   01" },
  CLEAR: { name: "Clear", stamp: "CLEAR   •   02", mark: 0x111f28 },
  G3: { name: "Bondi", stamp: "BONDI   •   03", mark: 0x043644 },
  SNES: {
    name: "Super Nintendo",
    stamp: "SNES   •   04",
    body: 0xbebdc0,
    bottom: 0xa09ea1,
    cord: 0x323332,
    caps: 0xd5d4d7,
    mods: 0x919295,
    enter: 0x505554,
    ink: 0x282b2a,
    // European PAL controller: each button colour follows its letter.
    keys: {
      Esc: [0x505554, 0xf8f6f1],
      X: [0x3664bd, 0xffffff],
      Y: [0x199564, 0xffffff],
      A: [0xdf423b, 0xffffff],
      B: [0xffc331, 0x282b2a],
    },
  },
  HAL: {
    name: "HAL 9000",
    stamp: "HAL   •   05",
    mark: 0xcfd4d3,
    body: 0x202124,
    bottom: 0x141517,
    cord: 0x212225,
    caps: 0x303135,
    mods: 0x242529,
    enter: 0xae171c,
    ink: 0x989998,
    modInk: 0xa0a09c,
  },
  XMAS: {
    name: "Mistletoe",
    stamp: "XMAS   •   06",
    mark: 0xcfd4d3,
    body: 0x164938,
    bottom: 0x0c3028,
    cord: 0x1b4033,
    caps: 0xf4eddb,
    mods: 0x95aa91,
    enter: 0xa82139,
    ink: 0x142c22,
    letters: { X: 0xa82139, M: 0xa82139, A: 0xa82139, S: 0xa82139 },
  },
  IBM: {
    name: "Model M",
    stamp: "IBM   •   07",
    body: 0xc6bfac,
    bottom: 0xa79f8b,
    cord: 0xa7a08e,
    caps: 0xe5deca,
    mods: 0x999488,
    enter: 0x235b9b,
    ink: 0x201e1c,
  },
  PANDA: {
    name: "Panda",
    stamp: "PANDA   •   08",
    mark: 0xcfd4d3,
    body: 0x1d1e20,
    bottom: 0x111215,
    cord: 0x1e2022,
    caps: 0xf7f7f5,
    mods: 0x252629,
    enter: 0x252629,
    ink: 0x141619,
    modInk: 0xffffff,
    bars: { L: 0x252629, R: 0xf7f7f5 },
  },
  VIM: {
    name: "Vim",
    stamp: "VIM   •   09",
    mark: 0xcfd4d3,
    body: 0x222b2c,
    bottom: 0x131a1c,
    cord: 0x1b2323,
    caps: 0x3e484a,
    mods: 0x263031,
    enter: 0x263031,
    ink: 0xe6efea,
    keys: Object.fromEntries(Array.from("HJKL", (k) => [k, [0x29945a, 0xffffff]])),
  },
  CMYK: {
    name: "Process",
    stamp: "CMYK   •   10",
    body: 0xcdcbbf,
    bottom: 0xb7b6ac,
    cord: 0x9c9b92,
    caps: 0xefece2,
    mods: 0xa9aba6,
    enter: 0xa9aba6,
    ink: 0x101314,
    enterInk: 0x101314,
    keys: {
      C: [0x00a9d8, 0x122832],
      M: [0xdd1779, 0xffffff],
      Y: [0xffda05, 0x2e260e],
      K: [0x151719, 0xffffff],
    },
  },
  GOLD: {
    name: "Gold",
    stamp: "GOLD   •   11",
    mark: 0x482c13,
    body: 0xefc578,
    bottom: 0xbe914a,
    cord: 0xb3935f,
    caps: 0xffe3a9,
    mods: 0xefc579,
    enter: 0xdb9d3e,
    ink: 0x352610,
    enterInk: 0x291e10,
  },
} satisfies Record<string, Palette>;

export type Finish = keyof typeof finishes;
export const palettes: Record<Finish, Palette> = finishes;

export const secretCodes: Finish[] = (Object.keys(palettes) as Finish[]).filter(
  (code) => code !== "CHALK" && code !== "GOLD",
);

export function capColours(
  p: Palette,
  { label, side, material }: { label: string; side?: Side; material: Pick<Material, "name"> },
): (number | undefined)[] {
  if (p.caps === undefined) return [];
  if (p.keys?.[label]) return p.keys[label];
  if (label === "return") return [p.enter, p.enterInk ?? 0xfffdf7];
  if (label === "space" && p.bars) return [p.bars[side!], p.ink];
  if (material.name.endsWith("Pebble")) return [p.mods, p.modInk ?? p.ink];
  return [p.caps, p.letters?.[label] ?? p.ink];
}
