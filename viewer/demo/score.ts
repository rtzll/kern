// The message is only visible through the physical keys. Each row gives the
// onset of a phrase (ms), then the gaps between strokes. Give a repeated key
// enough time to return even when the exposed mechanism is in slow motion.
const phrases: [start: number, text: string, ...gaps: number[]][] = [
  [242, "Hey ", 128, 96, 164],
  [784, "there!", 89, 117, 105, 129, 181],
  [1718, " I ", 171, 134],
  [2156, "just ", 91, 118, 99, 128],
  [2762, "wanted ", 113, 104, 121, 96, 131, 146],
  [3576, "to ", 109, 128],
  [3950, "show ", 91, 96, 117, 133],
  [4508, "off ", 103, 372, 136],
  [5246, "my ", 119, 132],
  [5628, "keyboard.", 98, 127, 99, 147, 100, 111, 135, 166],
  [6975, " It ", 156, 126, 133],
  [7540, "still ", 113, 89, 145, 392, 124],
  [8530, "works ", 105, 122, 115, 142, 163],
  [9360, ":)", 248],
  [10090, "\n"],
];
export const duration = 12500;
export const rate = 48000;

export function score() {
  const events: { type: "keydown" | "keyup"; at: number; key: string; code: string }[] = [];
  function tap(code: string, key: string, at: number, hold: number) {
    events.push({ type: "keydown", at, key, code }, { type: "keyup", at: at + hold, key, code });
  }
  const codes: Record<string, string> = {
    " ": "Space",
    "!": "Digit1",
    ".": "Period",
    ":": "Semicolon",
    ")": "Digit0",
    "\n": "Enter",
  };
  const holds = [104, 116, 94, 123, 107, 99, 129];
  let index = 0;
  for (const [start, text, ...gaps] of phrases) {
    let at = start;
    for (const [i, c] of Array.from(text).entries()) {
      if (i) at += gaps[i - 1];
      if (/[A-Z!]/.test(c)) tap(c === "!" ? "ShiftRight" : "ShiftLeft", "Shift", at - 72, 166);
      if (c === ":") tap("ShiftLeft", "Shift", at - 81, 440);
      tap(
        codes[c] ?? "Key" + c.toUpperCase(),
        c === "\n" ? "Enter" : c,
        at,
        c === "\n" ? 310 : holds[index++ % holds.length],
      );
    }
  }
  return events.sort((a, b) => a.at - b.at);
}
