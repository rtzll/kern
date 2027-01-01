import { MathUtils } from "three";
import { start } from "../app.ts";
import { score, duration, rate } from "./score.ts";

declare global {
  interface Window {
    film?: ReturnType<typeof film>;
  }
}

// Render the viewer itself without capturing the toolbar, a cursor or any
// screen pixels. Sound and key events advance on the same clock as the lens.
async function film() {
  let now = 0;
  const audio = new OfflineAudioContext(2, (duration * rate) / 1000, rate);
  MathUtils.seededRandom(62);
  const { canvas, camera, middle, draw, pose } = await start({
    audio,
    now: () => now,
    random: MathUtils.seededRandom,
  });
  const sound = document.getElementById("sound") as HTMLButtonElement;
  await (sound.onclick as () => Promise<void>)();
  if (sound.ariaPressed !== "true") throw Error(sound.title);
  const events = score();
  let shift = false;
  const { smoothstep, degToRad } = MathUtils;
  function position(t: number) {
    now = t;
    // Let the greeting play on the intact board. Lower the camera as the
    // keycaps rise, then pull back to leave room for the rest of the stack.
    const closing = t >= 10400;
    const u = closing ? 1 - smoothstep(t, 10400, 12180) : smoothstep(t, 840, 7410);
    pose(u, !closing);
    const lift = smoothstep(u, 0, 0.41);
    const pull = smoothstep(u, 0.36, 1);
    // Let the lens finish on Enter, a beat after the lowest layer settles.
    const drift = closing ? u : smoothstep(t, 350, 10090);
    const width = 22.2 + 0.65 * lift + 6.4 * pull + 1.15 * drift;
    camera.clearViewOffset();
    camera.zoom = (camera.right - camera.left) / width;
    camera.updateProjectionMatrix();
    const elevation = 66 - 32 * lift - 5 * pull - 2 * drift;
    const yaw = -5 * Math.sin(Math.PI * u);
    camera.position.setFromSphericalCoords(45, degToRad(90 - elevation), degToRad(yaw)).add(middle);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
  }

  const frame = document.createElement("canvas");
  frame.width = innerWidth;
  frame.height = innerHeight;
  const ctx = frame.getContext("2d", { alpha: false })!;
  ctx.imageSmoothingQuality = "high";
  // Match the viewer's warm grey studio sweep behind the transparent WebGL.
  ctx.scale(frame.width, frame.height);
  const sweep = ctx.createRadialGradient(0.48, 0.54, 0, 0.48, 0.54, Math.SQRT2 * 0.54);
  sweep.addColorStop(0, "#e0e0dc");
  sweep.addColorStop(0.68, "#d1d2cf");
  sweep.addColorStop(1, "#c2c3c0");
  ctx.fillStyle = sweep;
  function render(ms: number) {
    if (ms < now) throw Error("Render frames in time order");
    while (events.length && events[0].at <= ms) {
      const event = events.shift()!;
      position(event.at);
      if (event.key === "Shift") shift = event.type === "keydown";
      canvas.dispatchEvent(
        new KeyboardEvent(event.type, { ...event, shiftKey: shift, bubbles: true, cancelable: true }),
      );
    }
    position(ms);
    draw(ms);
    ctx.fillRect(0, 0, 1, 1);
    ctx.drawImage(canvas, 0, 0, 1, 1);
    return frame.toDataURL("image/png").split(",")[1];
  }
  async function mix() {
    if (events.length || shift) throw Error("Incomplete performance");
    const result = await audio.startRendering();
    const stereo = new Float32Array(result.length * 2);
    for (let i = 0; i < 2; i++) {
      const channel = result.getChannelData(i);
      for (let j = 0; j < channel.length; j++) stereo[2 * j + i] = channel[j];
    }
    const bytes = new Uint8Array(stereo.buffer);
    let raw = "";
    for (let i = 0; i < bytes.length; i += 16384) raw += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(raw);
  }
  return { render, mix };
}

window.film = film();
