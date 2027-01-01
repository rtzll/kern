// Exercise the actual offline bundles, including WebGL and physical key events.
// Run after a regular build and `playwright-core install chromium --only-shell`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, type Browser } from "playwright-core";
import { secretCodes } from "./palettes.ts";

const release = new URL("../index.html", import.meta.url);
const development = new URL("../dev.html", import.meta.url);
const hosted = "https://preview.invalid/dev.html";
const html = readFileSync(release, "utf8");
assert.doesNotMatch(html, /["']RESET["']|kern\.finishes\.dev|localStorage\.removeItem\(|oc-preview:/);
assert.match(html, /Keyboard sounds from Mechvibes/);
assert.match(readFileSync(development, "utf8"), /["']RESET["']/);

async function check(browser: Browser, width: number, height: number, touch: boolean) {
  const page = await browser.newPage({
    viewport: { width, height },
    // Keep the CSS viewport and hit targets at full size on CPU-only runners.
    deviceScaleFactor: process.env.CI ? 0.5 : 1,
    offline: true,
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: touch ? "reduce" : "no-preference",
  });
  page.setDefaultTimeout(process.env.CI ? 30000 : 10000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /WebGL.*warning|INVALID_OPERATION/i.test(message.text()))
      errors.push(message.text().slice(0, 500));
  });
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && request.url() !== hosted) errors.push(request.url());
  });
  await page.addInitScript(() => sessionStorage.setItem("keyboard.switchesShown", "1"));
  const start = Date.UTC(2026, 0, 1);
  await page.clock.install({ time: start });
  const load = async (url: string) => {
    await page.goto(url);
    await page.waitForSelector("#status[hidden]", { state: "attached" });
    assert.deepEqual(errors, []);
  };
  const type = async (text: string) => {
    await page.keyboard.type(text);
    await page.clock.fastForward(16);
  };
  const click = (selector: string) => (touch ? page.tap(selector) : page.click(selector));
  const items = () =>
    page.locator("#shelf button").evaluateAll((keys) => keys.map((k) => (k as HTMLElement).dataset.code));
  const state = async (finish: string, count: number) => {
    assert.equal(await page.getAttribute("body", "data-finish"), finish);
    assert.equal(await page.textContent("#counter"), `${count}/10`);
    assert.equal(await page.isVisible("#collection"), count > 0);
    if (count) assert.equal(await page.getAttribute("#shelf [aria-pressed=true]", "data-code"), finish);
    assert.deepEqual(errors, []);
  };
  // Coordinates on the assembled board at its initial 1440 × 900 framing.
  const tap = async (points: number[][]) => {
    for (const [x, y] of points)
      await page.touchscreen.tap((x * width) / 1440, (height - 56) / 2 + ((y - 422) * width) / 1440);
  };
  await load(release.href);
  assert.equal((await page.textContent("#wordmark"))?.trim(), "Kern");
  await page.focus("#keyboard");
  await page.keyboard.press("ArrowLeft");
  await page.waitForSelector("#reset");
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  const mark = await box("#wordmark"),
    reset = await box("#reset"),
    credit = await box("#credit-link");
  assert(mark.x + mark.width < reset.x && reset.x + reset.width < credit.x);
  await click("#reset");
  await page.waitForSelector("#reset", { state: "hidden" });
  await click("#credit-link");
  assert(await page.isVisible("#credits"));
  assert(!(await page.isVisible("#wordmark")));
  await page.keyboard.press("Escape");
  await page.waitForSelector("#wordmark");
  // Software rendering can outlast the discovery notice or the Gold delay.
  // Drive those timers explicitly and render once per command, not per key.
  await page.clock.pauseAt(start + 3_600_000);
  await type("KERN G4 GOLD ");
  await state("CHALK", 0);
  await type("CHALK RESET ");
  await state("CHALK", 0);
  if (touch)
    await tap([
      [536, 512],
      [379, 368],
    ]);
  else await type("g3");
  await state("G3", 1);
  await click("#found");
  assert.deepEqual(await items(), ["CHALK", "G3"]);
  assert.equal(await page.textContent("[data-code=CHALK]"), "Kern");
  await click("[data-code=CHALK]");
  await state("CHALK", 1);
  await click("[data-code=G3]");
  await type("g3");
  await state("CHALK", 1);
  assert(!(await page.isVisible("#found")));
  await type("g3chalk");
  await state("G3", 1);
  if (touch)
    await tap([
      [963, 489],
      [409, 430],
      [472, 443],
      [865, 565],
    ]);
  else await type("KeRn");
  await state("CHALK", 1);
  assert.deepEqual(await items(), ["CHALK", "G3"]);
  assert(!(await page.isVisible("#found")));
  const order = ["G3", ...secretCodes.filter((code) => code !== "G3")];
  for (let i = 1; i < order.length; i++) {
    await type(order[i].toLowerCase());
    await state(order[i], i + 1);
  }
  assert.deepEqual(await items(), ["CHALK", ...order]);
  await page.clock.fastForward(2400 - 16);
  await page.waitForSelector("body[data-finish=GOLD]");
  await page.waitForSelector(".imprint", { state: "detached" });
  await state("GOLD", 10);
  await type("reset");
  await state("GOLD", 10);
  await type("chalk");
  await state("GOLD", 10);
  await type("kern");
  await state("CHALK", 10);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("kern.finishes.v1")!)), order);
  await load(release.href);
  await state("CHALK", 10);
  await page.focus("#collection");
  for (const key of ["Enter", "End", "Enter"]) await page.keyboard.press(key);
  await state("GOLD", 10);
  assert.deepEqual(await items(), ["CHALK", ...order, "GOLD"]);
  assert(
    await page.locator("footer button").evaluateAll((buttons) =>
      buttons.every((button) => {
        const r = button.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
      }),
    ),
  );
  await click("[data-code=CLEAR]");
  await click("[data-code=SNES]");
  await state("SNES", 10);
  await click("#inspect");
  await click("#collection");
  await click("[data-code=G3]");
  await page.keyboard.press("Escape");
  assert(!(await page.isVisible("#shelf")));
  assert.equal(await page.getAttribute("#inspect", "aria-pressed"), "true");
  await page.keyboard.press("Escape");
  assert.equal(await page.getAttribute("#inspect", "aria-pressed"), "false");
  await state("G3", 10);

  // Ignore stale or duplicated entries. Derive Gold from the known codes.
  await page.evaluate(() => localStorage.setItem("kern.finishes.v1", '["G4","GOLD","SNES","SNES"]'));
  await load(release.href);
  await state("CHALK", 1);
  assert.deepEqual(await items(), ["CHALK", "SNES"]);

  await load(development.href);
  await state("CHALK", 0);
  await type("IBM preset ");
  await state("IBM", 1);
  await type("CHALK");
  await state("IBM", 1);
  await type("KERN");
  await state("CHALK", 1);
  if (touch)
    await tap([
      [536, 512],
      [999, 424],
      [1029, 475],
      [410, 487],
    ]);
  else await type("GoLd");
  await state("GOLD", 10);
  const complete = ["CHALK", "IBM", ...secretCodes.filter((code) => code !== "IBM"), "GOLD"];
  assert.deepEqual(await items(), complete);
  assert(!(await page.isVisible("#found")));
  await load(development.href);
  await state("CHALK", 10);
  assert.deepEqual(await items(), complete);
  await type("gold");
  await state("GOLD", 10);
  assert.deepEqual(await items(), complete);
  if (touch)
    await tap([
      [472, 443],
      [409, 430],
      [348, 475],
      [409, 430],
      [535, 455],
    ]);
  else await type("ReSeT");
  await state("CHALK", 0);
  assert(!(await page.isVisible("#found")));
  await load(development.href);
  await state("CHALK", 0);
  await type("GOLD");
  await state("GOLD", 10);
  assert.deepEqual(await items(), ["CHALK", ...secretCodes, "GOLD"]);
  await type("RESET");
  await state("CHALK", 0);
  await type(order.join("") + "RESET");
  await page.clock.fastForward(3500);
  await state("CHALK", 0);
  assert.deepEqual(await items(), []);

  // Even a development file must ignore both shortcuts away from localhost.
  await page.route(hosted, (route) =>
    route.fulfill({ contentType: "text/html", body: readFileSync(development) }),
  );
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    }),
  );
  await load(hosted);
  await type("G3GOLD");
  await state("G3", 1);
  await type("RESET");
  await state("G3", 1);
  await page.close();
  console.log(`${width} × ${height}: collection, completion, cutaway and development isolation passed`);
}

const browser = await chromium.launch({
  args: [
    "--mute-audio",
    ...(process.platform === "darwin" && !process.env.CI
      ? ["--enable-gpu", "--use-angle=metal"]
      : ["--enable-unsafe-swiftshader"]),
  ],
});
try {
  await check(browser, 1280, 720, false);
  await check(browser, 320, 640, true);
} finally {
  await browser.close();
}
