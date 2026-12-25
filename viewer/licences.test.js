import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = path => readFileSync(new URL(path,import.meta.url));
const text = path => read(path).toString().trim().replaceAll("\r\n","\n");

test("the bundled Three.js notice matches the installed version",()=>{
  assert.equal(text("Three-LICENSE.txt"),text("node_modules/three/LICENSE"));
});

test("the downloadable samples, demos and social preview retain their credits",()=>{
  const sounds=text("audio/credits.txt");
  const art=text("../assets/credit.txt");
  assert.match(sounds,/Keyboard sounds from Mechvibes \(https:\/\/mechvibes\.com\)/);
  assert.ok(read("audio/mx-brown.wav").includes(sounds));
  const video=read("../assets/demo/hero.mp4");
  assert.ok(video.includes(sounds) && video.includes(art));
  assert.ok(read("../assets/demo/hero.gif").includes(art));
  assert.ok(read("../assets/kern.png").includes(art));
});
