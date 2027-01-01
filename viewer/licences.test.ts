import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = (path: string) => readFileSync(new URL(path, import.meta.url));
const text = (path: string) => read(path).toString().trim().replaceAll("\r\n", "\n");

test("the bundled Three.js notice matches the installed version", () => {
  assert.equal(text("Three-LICENSE.txt"), text("node_modules/three/LICENSE"));
});

test("the bundled meshoptimizer notice matches the installed version", () => {
  assert.equal(text("Meshoptimizer-LICENSE.txt"), text("node_modules/meshoptimizer/LICENSE.md"));
});

test("the downloadable samples, demos and social preview retain their credits", () => {
  const sounds = text("audio/credits.txt");
  const art = text("../assets/credit.txt");
  assert.match(sounds, /Keyboard sounds from Mechvibes \(https:\/\/mechvibes\.com\)/);
  assert.ok(read("audio/mx-brown.wav").includes(sounds));
  assert.ok(read("audio/mx-brown.flac").includes(sounds));
  const video = read("../assets/demo/hero.mp4");
  assert.ok(video.includes(sounds) && video.includes(art));
  assert.ok(read("../assets/demo/hero.gif").includes(art));
  assert.ok(read("../assets/kern.png").includes(art));
});

test("the shipped FLAC holds exactly the samples of the WAV", () => {
  const wav = read("audio/mx-brown.wav"),
    flac = read("audio/mx-brown.flac");
  const chunk = wav.indexOf("data", 12);
  const samples = wav.subarray(chunk + 8, chunk + 8 + wav.readUInt32LE(chunk + 4));
  // STREAMINFO ends with the MD5 of the unencoded audio.
  assert.equal(flac.toString("ascii", 0, 4), "fLaC");
  assert.deepEqual(flac.subarray(26, 42), createHash("md5").update(samples).digest());
});
