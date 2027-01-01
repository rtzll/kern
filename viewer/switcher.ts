import { palettes, secretCodes, type Finish } from "./palettes.ts";
import type { Command } from "./input.ts";
import type { Sound } from "./sound.ts";

// Face, side wall, print and the small identifying marks on the selector.
// These colours are for the unlit controls; the scene uses sRGB in palettes.js.
const swatches: Record<Finish, string[]> = {
  CHALK: ["#f6f2e7", "#afa997", "#262722", "#a9aba6", "#ff5717"],
  CLEAR: [
    "linear-gradient(115deg,#b3dae7,#edfbff 52%,#b5dae7)",
    "#6f99ac",
    "#163244",
    "#608899",
    "#80b3c9",
    "#f6ffff",
  ],
  G3: [
    "linear-gradient(120deg,#00a1bb,#4acfdf 54%,#0596ae)",
    "#127485",
    "#07313c",
    "#057489",
    "#f4ffff",
    "#f4ffff",
  ],
  SNES: ["#d6d5d9", "#909296", "#222729", "#305ec0", "#119464", "#e13b36", "#ffbc0a"],
  HAL: ["#282a2d", "#111214", "#f1f0eb", "radial-gradient(circle,#ffb269 3%,#f32722 44%,#a00e10 85%)"],
  XMAS: ["#20503b", "#0e3525", "#fff5dc", "#f3e7cf", "#b61f3c"],
  IBM: ["#e4dac3", "#a3957a", "#342e27", "#a4a095", "#255c98"],
  PANDA: ["#fdfcf9", "#303232", "#121314", "#17191a", "#eeede8"],
  VIM: ["#2d3839", "#192222", "#f1fff8", "#3ba565", "#3ba565", "#3ba565", "#3ba565"],
  CMYK: ["#f5f2e9", "#adaea4", "#202629", "#00a9d8", "#dd1779", "#ffda05", "#151719"],
  GOLD: [
    "linear-gradient(117deg,#cf963c,#ffedae 38%,#e2af55 74%,#f4cc83)",
    "#926028",
    "#482e10",
    "#895c18",
    "#895c18",
    "#895c18",
  ],
};
const $ = (id: string) => document.getElementById(id)!;
const total = secretCodes.length + 1;

function paint(element: HTMLElement, code: Finish) {
  const [face, side, ink] = swatches[code];
  element.style.setProperty("--face", face);
  element.style.setProperty("--side", side);
  element.style.setProperty("--label", ink);
}

function finishKey(code: Finish) {
  const key = document.createElement("button");
  key.className = "key";
  key.dataset.code = code;
  paint(key, code);
  const secret = secretCodes.includes(code),
    { name } = palettes[code];
  key.title = code === "CHALK" ? `${name} · original finish` : name;
  key.setAttribute("aria-label", secret ? `${code} · ${key.title}` : key.title);
  const face = document.createElement("span"),
    marks = document.createElement("small");
  marks.setAttribute("aria-hidden", "true");
  for (const background of swatches[code].slice(3)) {
    const mark = document.createElement("i");
    mark.style.background = background;
    marks.append(mark);
  }
  face.append(secret ? code : name, marks);
  key.append(face);
  return key;
}

export function switcher({
  select,
  play,
  snapshot,
  reduced,
  signal,
}: {
  select: (code: Finish) => void;
  play: Sound;
  snapshot: () => HTMLCanvasElement | null;
  reduced: MediaQueryList;
  signal: AbortSignal;
}) {
  const tray = $("shelf"),
    opener = $("collection"),
    notice = $("found"),
    live = $("discovery");
  // Persist only unique discoveries, in order. Always start in Chalk.
  const saveKey = DEV_SHORTCUTS ? "kern.finishes.dev.v1" : "kern.finishes.v1";
  const found = new Set<Finish>();
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(saveKey) ?? "null");
    if (Array.isArray(saved)) for (const code of saved) if (secretCodes.includes(code)) found.add(code);
  } catch {
    /* Local files may have no storage. */
  }
  function save() {
    try {
      if (DEV_SHORTCUTS && !found.size) localStorage.removeItem(saveKey);
      else localStorage.setItem(saveKey, JSON.stringify([...found]));
    } catch {
      /* Session only. */
    }
  }
  let current: Finish = "CHALK",
    still: HTMLCanvasElement | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined,
    rewardTimer: ReturnType<typeof setTimeout> | undefined;
  const buttons = () => Array.from(tray.querySelectorAll("button"));
  function quiet() {
    clearTimeout(noticeTimer);
    notice.hidden = true;
  }
  function open(value: boolean, keyboard = false) {
    quiet();
    tray.hidden = !value;
    opener.setAttribute("aria-expanded", String(value));
    if (keyboard) {
      const target = value ? tray.querySelector<HTMLElement>("[aria-pressed=true]")! : opener;
      target.focus({ preventScroll: true });
    }
  }
  function render() {
    // Chalk has its own double-height key. Only the two banks on its
    // right count towards the total. Gold fills the last slot on reveal.
    const items: Finish[] = [...found];
    const complete = found.size === secretCodes.length && !rewardTimer;
    if (complete) items.push("GOLD");
    opener.hidden = !items.length;
    opener.classList.toggle("complete", complete);
    $("counter").textContent = `${items.length}/${total}`;
    opener.setAttribute("aria-label", `Finishes, ${items.length} of ${total} unlocked`);
    const focus = tray.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.code
      : null;
    tray.replaceChildren();
    if (!items.length) return;
    const columns = items.length <= 5 ? items.length : Math.ceil(items.length / 2);
    const awards = document.createElement("div");
    awards.className = "awards";
    tray.style.setProperty("--units", String(Math.min(items.length + 1, 6)));
    tray.append(finishKey("CHALK"), awards);
    for (let i = 0; i < items.length; i += columns) {
      const row = document.createElement("div");
      row.className = "bank";
      row.append(...items.slice(i, i + columns).map(finishKey));
      awards.append(row);
    }
    if (focus) tray.querySelector<HTMLElement>(`[data-code="${focus}"]`)?.focus({ preventScroll: true });
  }
  function show(code: Finish, rebuild = false) {
    still?.remove();
    still = null;
    if (current !== code) {
      current = code;
      document.body.dataset.finish = code;
      select(code);
    }
    if (rebuild) render();
    for (const key of buttons()) key.setAttribute("aria-pressed", String(key.dataset.code === current));
  }
  function choose(code: Finish, rebuild = false) {
    // A deliberate selection during the final pause still earns Gold.
    const pending = !!rewardTimer;
    clearTimeout(rewardTimer);
    rewardTimer = undefined;
    show(code, rebuild || pending);
  }
  function reveal() {
    quiet();
    const frame = reduced.matches || document.hidden ? null : snapshot();
    choose("GOLD");
    live.textContent = `Gold. ${total} of ${total} unlocked.`;
    if (!frame) return;
    still = frame;
    void frame
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 880, easing: "cubic-bezier(.43,0,.26,1)" })
      .finished.then(() => {
        frame.remove();
        if (still === frame) still = null;
      });
  }
  function discover(code: Command) {
    open(false);
    if (DEV_SHORTCUTS && (code === "RESET" || code === "GOLD")) {
      // Adding to the set preserves the order of earlier discoveries.
      if (code === "GOLD") for (const secret of secretCodes) found.add(secret);
      else found.clear();
      save();
      choose(code === "GOLD" ? "GOLD" : "CHALK", true);
      live.textContent = code === "GOLD" ? `Gold. ${total} of ${total} unlocked.` : "";
      return;
    }
    if (code === "KERN") return choose("CHALK");
    // Only development builds issue RESET, which returned above.
    const finish = code as Finish;
    if (found.has(finish)) return choose(finish === current ? "CHALK" : finish);
    found.add(finish);
    save();
    if (found.size === secretCodes.length) rewardTimer = setTimeout(reveal, 2400);
    show(finish, true);
    const text = `${found.size} of ${total} unlocked`;
    notice.querySelector("span")!.textContent = finish;
    notice.querySelector("b")!.textContent = text;
    paint(notice, finish);
    live.textContent = `${palettes[finish].name}. ${text}.`;
    notice.hidden = false;
    noticeTimer = setTimeout(quiet, 2950);
  }
  opener.onclick = (e) => {
    play.snap(!!tray.hidden);
    open(!!tray.hidden, !e.detail);
  };
  notice.onclick = (e) => {
    play.snap(true);
    open(true, !e.detail);
  };
  tray.onclick = (e) => {
    const key = (e.target as Element).closest("button");
    if (!key) return;
    play.snap(true);
    choose(key.dataset.code as Finish);
  };
  tray.onkeydown = (e) => {
    const all = buttons(),
      index = all.indexOf(e.target as HTMLButtonElement);
    if (index < 0) return;
    const columns = tray.querySelector(".bank")!.childElementCount;
    const next = (
      {
        ArrowLeft: index - 1,
        ArrowRight: index + 1,
        Home: 0,
        End: all.length - 1,
        ArrowDown: index === 0 ? 1 : Math.min(index + columns, all.length - 1),
        ArrowUp: Math.max(index - columns, 0),
      } as Record<string, number>
    )[e.key];
    if (next === undefined) return;
    e.preventDefault();
    all[(next + all.length) % all.length].focus({ preventScroll: true });
  };
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !tray.hidden) {
        e.preventDefault();
        e.stopImmediatePropagation();
        open(false, tray.contains(document.activeElement));
      }
    },
    { capture: true, signal },
  );
  function outside(e: Event) {
    if (!tray.hidden && !(e.target as Element).closest?.("#collection,#shelf,#found")) open(false);
  }
  document.addEventListener("pointerdown", outside, { capture: true, signal });
  document.addEventListener("focusin", outside, { signal });
  // The return to #keyboard can fire after the next discovery.
  window.addEventListener(
    "hashchange",
    () => {
      if (location.hash === "#credits") open(false);
    },
    { signal },
  );
  signal.addEventListener("abort", () => {
    clearTimeout(noticeTimer);
    clearTimeout(rewardTimer);
    still?.remove();
  });
  show("CHALK", true);
  return discover;
}
