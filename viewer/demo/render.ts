// Run after the regular build. The film and the standalone viewer share the
// model, camera, mechanisms, keyboard input and Web Audio graph.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { duration, rate } from "./score.ts";
import { packModel } from "../model.ts";

const root = resolve(import.meta.dirname, "../..");
const proof = process.argv.includes("--proof");
const work = join(root, proof ? ".work/proof" : ".work/demo");
const output = join(root, "assets/demo");
const fps = 60;
const frames = (duration * fps) / 1000;
const file = (i: number) => join(work, `${String(i).padStart(4, "0")}.png`);
const beats = [
  0, 370, 1350, 2090, 2550, 3000, 3500, 4050, 4600, 5180, 6060, 7060, 8050, 9690, 10320, 11000, 11500, 12100,
];
const times = proof ? beats : Array.from({ length: frames }, (_, i) => (i * 1000) / fps);
mkdirSync(work, { recursive: true });
const data = gzipSync(await packModel(readFileSync(join(root, "Kern.glb")))).toString("base64");
const js = await build({
  entryPoints: [join(import.meta.dirname, "film.ts")],
  bundle: true,
  format: "iife",
  write: false,
  loader: { ".flac": "binary" },
  define: { MODEL_DATA: JSON.stringify(data), MODEL_URL: '""', DEV_SHORTCUTS: "false" },
});
const html = readFileSync(join(root, "viewer/page.html"), "utf8");
const browser = await chromium.launch({
  args: process.platform === "darwin" ? ["--enable-gpu", "--use-angle=metal"] : ["--enable-gpu"],
});
const raw = join(work, "sound.f32");
try {
  const page = await browser.newPage({
    viewport: proof ? { width: 720, height: 480 } : { width: 1920, height: 1280 },
    deviceScaleFactor: 2,
    reducedMotion: "no-preference",
  });
  const errors: Error[] = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.setContent(html);
  await page.addScriptTag({ content: js.outputFiles[0].text });
  for (const [i, t] of times.entries()) {
    const png = await page.evaluate(async (ms) => (await window.film!).render(ms), t);
    if (errors.length) throw errors[0];
    writeFileSync(file(i), Buffer.from(png, "base64"));
    if (!proof && (i + 1) % fps === 0) console.log(`${i + 1}/${frames} frames`);
  }
  const mix = await page.evaluate(async () => (await window.film!).mix());
  writeFileSync(raw, Buffer.from(mix, "base64"));
} finally {
  await browser.close();
}

const ffmpeg = (...args: string[]) =>
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args], { stdio: "inherit" });
const pattern = join(work, "%04d.png");
if (proof) {
  ffmpeg("-i", pattern, "-vf", "scale=540:360,tile=3x6", "-frames:v", "1", join(work, "proof.png"));
  console.log(join(work, "proof.png"));
} else {
  mkdirSync(output, { recursive: true });
  const mp4 = join(output, "hero.mp4"),
    gif = join(work, "loop.gif");
  const art = readFileSync(join(root, "assets/credit.txt"), "utf8").trim();
  const credits = readFileSync(join(root, "viewer/audio/credits.txt"), "utf8");
  ffmpeg(
    "-framerate",
    String(fps),
    "-i",
    pattern,
    "-f",
    "f32le",
    "-ar",
    String(rate),
    "-ac",
    "2",
    "-i",
    raw,
    "-frames:v",
    String(frames),
    "-vf",
    "scale=out_color_matrix=bt709,format=yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "21.5",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-af",
    "volume=13.5dB,alimiter=limit=0.78:level=false:latency=true",
    "-c:a",
    "aac",
    "-b:a",
    "224k",
    "-metadata",
    "title=Kern — Split mechanical keyboard in Chalk",
    "-metadata",
    `comment=${art}\n\n${credits}`,
    "-movflags",
    "+faststart",
    mp4,
  );
  // Quantise from the original RGB frames to keep the fine legends sharp.
  ffmpeg(
    "-framerate",
    String(fps),
    "-i",
    pattern,
    "-filter_complex",
    "fps=14,scale=624:416:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors=224[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
    "-loop",
    "0",
    gif,
  );
  execFileSync("gifsicle", ["-O2", "--lossy=32", "--comment", art, gif, "-o", join(output, "hero.gif")], {
    stdio: "inherit",
  });
  unlinkSync(gif);
  console.log(output);
}
for (const i of times.keys()) unlinkSync(file(i));
unlinkSync(raw);
