import { MathUtils } from "three";
import type { Stroke } from "./types.ts";

const { smoothstep } = MathUtils;

// Visual time, in milliseconds. There is no input queue. A fitted cap and
// stem travel together; separating them makes the handoff easier to see.
export function startStroke(key: Stroke, now: number, separation: number, reduced: boolean, inspect = false) {
  const slow = reduced ? 0 : separation;
  key.since = now;
  key.lag = inspect ? 0 : 38 * slow;
  key.pace = inspect ? 2.35 : 1 + 1.35 * slow;
  key.debounce = inspect ? 34 : 12 + 50 * slow;
  key.until = now + (inspect && !reduced ? 155 : 100 + 155 * slow);
  key.contactAt = key.lag + 22 * key.pace;
  key.bottomAt = key.lag + 52 * key.pace;
}

// The leaf snaps at 61% travel, well before the hard stop. On the way
// back it reopens at half travel. The plate takes the load at bottom-out.
function descend(t: number) {
  return 0.61 * smoothstep(t, -4, 22) + 0.39 * smoothstep(t, 24, 52);
}
export function stroke(key: Stroke, now: number, reduced: boolean) {
  if (key.since === -Infinity) return false;
  const age = Math.max(0, now - key.since);
  const elapsed = key.held ? 0 : Math.max(0, now - key.until);
  const { pace, lag, contactAt, debounce, bottomAt } = key;
  const off = elapsed / pace;
  const cap = descend(age / pace) * (1 - smoothstep(off, 0, 56));
  const stem = descend((age - lag) / pace) * (1 - smoothstep(off, 0, 56));
  const closed = age >= contactAt && off < 28;
  const accepted = age >= contactAt + debounce && elapsed < 28 * pace + debounce;
  const contact = smoothstep(age, contactAt, contactAt + 10) * (1 - smoothstep(off, 28, 58));
  const on = age - contactAt - debounce;
  const light =
    smoothstep(on, 0, 14) *
    (1 - 0.32 * smoothstep(on, 26, 125)) *
    (1 - smoothstep(elapsed - 28 * pace - debounce, 0, 92 * pace));
  const load = (age - bottomAt) / pace;
  const force =
    smoothstep(load, -16, 6) * (1 - 0.53 * smoothstep(load, 6, 40)) * (1 - smoothstep(off, 0, 38));
  const strength = 0.25 * (1 - smoothstep(off, 0, 65)) + 0.75 * cap;
  const held = !!key.held || now < key.until;
  key.capDepth = reduced ? 0 : cap;
  key.depth = reduced ? 0 : stem;
  key.contact = reduced ? held : closed;
  key.registered = reduced ? held : accepted;
  key.pads = reduced ? Number(held) : contact;
  key.light = reduced ? Number(held) : light;
  key.force = reduced ? 0 : force;
  key.press = reduced ? Number(held) : strength;
  key.switchPress = reduced ? Number(held) : stem;
  return key.held ? !reduced && on < 125 : held || key.light > 0 || key.press > 0 || key.pads > 0;
}

// Manual inspection can pause or reverse anywhere in the stroke. Don't
// acknowledge a fleeting touch until the contact has actually stayed shut.
export function contactSensor() {
  let closed = false,
    registered = false,
    changed = -Infinity;
  return {
    sample(this: void, depth: number, now: number, reduced: boolean) {
      const next = closed ? depth > 0.5 : depth >= 0.61;
      const snapped = next !== closed;
      if (snapped) {
        closed = next;
        changed = now;
      }
      if (reduced || now - changed >= 34) registered = closed;
      return { closed, registered, snapped, pending: closed !== registered };
    },
  };
}
