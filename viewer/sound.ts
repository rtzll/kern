import { MathUtils, Vector3, type Camera } from "three";
import recording from "./audio/mx-brown.flac";
import codes from "./audio/keys.json";
import type { Key, Side } from "./types.ts";

/** An offline render supplies its own clock, randomness and audio graph. */
export interface Take {
  audio: OfflineAudioContext;
  now: () => number;
  random: () => number;
}

export interface Sound {
  (key: Key, release?: boolean, delay?: number): void;
  damp(side: Side | null | undefined): void;
  brass(side: Side, x: number): void;
  pluck(tension: number, power: number, x: number): void;
  snap(closed: boolean): void;
  spin(pan: number): void;
  slide(speed: number, x: number): void;
  pose(next: number, detail: boolean, silent?: boolean): void;
  /** Fetch the recordings ahead of the first unmute, if they aren't embedded. */
  preload(): void;
  dispose(): void;
}
type Bank = Record<string, AudioBuffer>;
type Mode = [hz: number, amplitude: number, decay: number];

let download: Promise<ArrayBuffer> | undefined;
function recorded() {
  if (typeof recording !== "string") return Promise.resolve(recording.buffer);
  const url = recording;
  return (download ??= fetch(url)
    .then((response) => {
      if (!response.ok) throw Error("Sound download failed: " + response.status);
      return response.arrayBuffer();
    })
    .catch((error) => {
      download = undefined;
      throw error;
    }));
}

// Keyboard sounds from Mechvibes (https://mechvibes.com). See audio/credits.txt.
// Decode once on audio unlock. Slice by fraction of the decoded length because
// Web Audio resamples to the device rate, which may be 44.1, 48 or 96 kHz.
async function loadKeys(context: BaseAudioContext, bank: Bank) {
  // Decoding takes ownership of the bytes, so keep the cached copy whole.
  const buffer = await context.decodeAudioData((await recorded()).slice(0));
  const samples = buffer.getChannelData(0);
  const boundary = (i: number) => Math.round((i * buffer.length) / (2 * codes.length));
  for (const [i, code] of codes.entries()) {
    for (const release of [0, 1]) {
      const index = 2 * i + release;
      const clip = samples.subarray(boundary(index), boundary(index + 1));
      const sound = context.createBuffer(1, clip.length, buffer.sampleRate);
      sound.copyToChannel(clip, 0);
      bank[release ? code + "Up" : code] = sound;
    }
  }
}

// Additional material resonances: [Hz, amplitude, decay in seconds]. Keep
// the housing and plate short; only the loose parts should ring out.
const modes: Record<string, Mode[]> = {
  plastic: [
    [396, 0.46, 0.008],
    [948, 0.23, 0.004],
    [3030, 0.14, 0.002],
  ],
  wire: [
    [1780, 0.18, 0.016],
    [3312, 0.09, 0.009],
  ],
  switch: [
    [974, 0.42, 0.003],
    [2417, 0.16, 0.002],
    [4230, 0.13, 0.001],
  ],
  coil: [
    [2148, 0.18, 0.014],
    [3664, 0.075, 0.008],
    [5300, 0.044, 0.006],
  ],
  plate: [
    [668, 0.25, 0.008],
    [1377, 0.19, 0.004],
    [2882, 0.073, 0.002],
  ],
  case: [
    [223, 0.39, 0.013],
    [384, 0.25, 0.009],
    [731, 0.12, 0.005],
  ],
  brass: [
    [783, 0.32, 0.24],
    [1102, 0.16, 0.31],
    [2137, 0.12, 0.143],
    [3760, 0.09, 0.051],
  ],
  cord: [
    [108, 0.48, 0.096],
    [216, 0.19, 0.061],
    [326, 0.13, 0.035],
    [542, 0.08, 0.019],
  ],
  seat: [
    [122, 0.62, 0.042],
    [267, 0.33, 0.022],
    [597, 0.21, 0.017],
    [1867, 0.14, 0.006],
  ],
};
function sample(context: BaseAudioContext, name: string, partials: Mode[], random: () => number) {
  const rate = context.sampleRate;
  const seconds = Math.max(...partials.map((m) => m[2])) * 6;
  const buffer = context.createBuffer(1, Math.ceil(rate * seconds), rate);
  const data = buffer.getChannelData(0);
  let low = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate,
      white = random() * 2 - 1;
    low += 0.35 * (white - low);
    let value = ((white - low) * 0.44 + low * 0.66) * Math.exp(-t * 540);
    for (const [hz, amp, decay] of partials) {
      const phase = t * hz + (name === "cord" ? 0.29 : 0) * (1 - Math.exp(-45 * t));
      value += amp * Math.sin(2 * Math.PI * phase) * Math.exp(-t / decay);
    }
    data[i] = value * Math.min(1, t * 9000, (seconds - t) * 200);
  }
  return buffer;
}

export function switchSound(button: HTMLButtonElement, camera: Camera, take?: Take): Sound {
  const random = take?.random ?? Math.random;
  const bank: Bank = {},
    buses: Partial<Record<Side, GainNode>> = {},
    point = new Vector3();
  // All four are created together on the first unmute, before anything can play.
  let context!: BaseAudioContext, master!: GainNode, ready: Promise<void> | undefined;
  let enabled = false,
    damped: Side | null | undefined = null,
    amount = 0,
    macro = false;
  let drag: { src: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode } | null = null;
  const resume = () => (context as AudioContext).resume();
  const { smoothstep, clamp } = MathUtils;
  function voice(name: string, level: number, pitch: number, pan = 0, delay = 0, side: Side | null = null) {
    if (!enabled || level < 0.002) return;
    const source = context.createBufferSource(),
      gain = context.createGain(),
      panner = context.createStereoPanner();
    source.buffer = bank[name];
    source.playbackRate.value = pitch;
    panner.pan.value = clamp(pan, -0.9, 0.9);
    gain.gain.value = level;
    source
      .connect(gain)
      .connect(panner)
      .connect((side && buses[side]) || master);
    source.start((take ? take.now() / 1000 : context.currentTime) + delay);
  }
  const play = ((key: Key, release = false, delay = 0) => {
    if (!enabled) return;
    if (!take && context.state === "suspended") void resume();
    const side = key.side;
    const cap = 1 - smoothstep(amount, 0.015, 0.27);
    const anchor = cap > 0.5 ? key.cap : key.socket;
    const pan = macro
      ? 0
      : anchor.localToWorld(point.set(0, cap > 0.5 ? key.center : key.stemTop, 0)).project(camera).x * 0.82;
    const edge = clamp(Math.hypot(key.home.x / 4, key.home.z / 3), 0, 1);
    const pitch = 0.88 + 0.045 * edge + 0.022 * (random() - 0.5);
    const plate = macro ? 0 : 1 - smoothstep(amount, 0.33, 0.58);
    const level = (release ? 0.58 : 1) * (0.965 + 0.07 * random());
    const space = key.label === "space";
    // The two thumb bars share one recording. Offset the shorter bar slightly
    // so the physical Space key produces one wide, uneven impact.
    const scale = space ? (side === "L" ? 0.86 : 1.06) : 1;
    const clip = (code: string) => (release ? code + "Up" : code);
    if (space && side === "R") delay += 0.003;
    voice(clip(key.code), level * cap * (space ? 1.32 : 1.8), pitch * scale, pan, delay);
    // Keep an immediate attack. With the parts apart there's time to hear
    // the leaf separately from the stem hitting the floor of its housing.
    if (!macro && !release && key.lag > 0) {
      const age = (take ?? performance).now() - key.since;
      const weight = key.lag / 38;
      const at = (t: number) => delay + Math.max(0, t - age) / 1000;
      if (age < key.contactAt) voice("switch", 0.27 * weight, 1.45 * pitch, pan, at(key.contactAt));
      if (age < key.bottomAt) voice("switch", 0.22 * weight, pitch, pan, delay);
      delay = at(key.bottomAt);
    }
    // Bare housings get a tighter strike, without the wide keys' stabilizers.
    const bare = level * (1 - cap);
    voice(clip(key.width > 1.3 ? "KeyF" : key.code), 1.05 * bare, pitch * 1.32, pan, delay);
    voice("switch", 0.35 * bare, pitch, pan, delay + 0.006);
    voice("coil", bare * (0.09 + 0.18 * (1 - plate)), pitch, pan, delay + 0.009);
    // The recording peaks 8 ms in. The desk responds to that impact and
    // damps under the resting hand, independently on each half.
    const impact = delay + 0.008 / pitch;
    const body = level * plate * (release ? 0.6 : 1.45);
    voice("plate", body * (0.1 + 0.08 * edge), pitch, pan, impact, side);
    voice("case", body * (space ? 0.39 : 0.32 - 0.09 * edge), pitch * scale, pan, impact + 0.001, side);
  }) as Sound;
  // Damping applies to rings still sounding as well as future impacts.
  play.damp = (side) => {
    damped = side;
    if (ready)
      for (const [id, bus] of Object.entries(buses))
        bus.gain.setTargetAtTime(id === side ? 0.12 : 1, context.currentTime, 0.009);
  };
  play.brass = (side, x) => {
    voice("brass", 0.76, side === "L" ? 1.07 : 0.96, x, 0, side);
    voice("wire", 0.43, 1.3, x);
  };
  play.pluck = (tension, power, x) => {
    voice("cord", 0.45 + power * 0.54, 0.76 + tension * 1.25, x);
    voice("wire", 0.16 * power, 0.5 + tension * 0.32, x);
  };
  play.snap = (closed) => voice("switch", closed ? 0.72 : 0.4, closed ? 1.6 : 1.88);
  play.spin = (pan) => voice("wire", 0.3, 0.76, pan);
  play.slide = (speed, x) => {
    if (!enabled) return;
    const now = context.currentTime;
    if (!drag) {
      if (!speed) return;
      const src = context.createBufferSource(),
        gain = context.createGain(),
        pan = context.createStereoPanner();
      src.buffer = bank.friction;
      src.loop = true;
      gain.gain.value = 0;
      src.connect(gain).connect(pan).connect(master);
      src.start();
      drag = { src, gain, pan };
    }
    const { gain, src, pan } = drag;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0.32 * speed, now, 0.018);
    if (speed) gain.gain.setTargetAtTime(0, now + 0.065, 0.027);
    pan.pan.setTargetAtTime(x, now, 0.02);
    src.playbackRate.setTargetAtTime(0.55 + 0.81 * speed, now, 0.024);
    if (!speed) {
      src.stop(now + 0.12);
      drag = null;
    }
  };
  // Crossings work in either direction. A fast scrub plays a cluster,
  // never a queue of clicks left running after the slider changes course.
  play.pose = (next, detail, silent) => {
    const prev = amount;
    amount = next;
    macro = detail;
    if (!enabled || silent || prev === next) return;
    const opening = next > prev;
    const crossed = (t: number) => (opening ? prev < t && next >= t : prev >= t && next < t);
    let count = 0;
    function tick(t: number, name: string, pitch: number, volume: number, pan = 0) {
      if (!crossed(t) || count >= 6) return;
      voice(name, volume, pitch * (opening ? 1.17 : 0.96), pan, count++ * 0.006);
    }
    for (const [i, t] of (detail
      ? [0.045, 0.35, 0.47, 0.68]
      : [0.073, 0.094, 0.115, 0.136, 0.157, 0.4, 0.42, 0.44, 0.46, 0.48, 0.51, 0.67]
    ).entries()) {
      const x = (i % 2 ? 1 : -1) * 0.41;
      tick(
        t,
        t < 0.33 ? "plastic" : t < 0.5 ? "switch" : "plate",
        0.86 + 0.07 * (i % 4),
        0.38,
        detail ? 0 : x,
      );
      if (!detail) tick(t + 0.007, "wire", 0.8 + 0.05 * i, 0.21, -x);
    }
    if (!opening && next === 0) voice("seat", detail ? 0.45 : 0.92, detail ? 1.5 : 1, 0, count * 0.006);
  };
  button.onclick = async () => {
    try {
      if (!ready) {
        context = take?.audio ?? new AudioContext({ latencyHint: "interactive" });
        ready = loadKeys(context, bank);
        // Awaited below. Don't report it twice if setup fails first.
        ready.catch(() => {});
        master = context.createGain();
        master.gain.value = 0;
        // Simultaneous impacts can add up on a chord. Round only the loudest
        // peaks, without a compressor's lookahead delay on every key.
        const limiter = context.createWaveShaper();
        limiter.curve = Float32Array.from({ length: 1025 }, (_, i) => {
          const x = i / 512 - 1;
          return Math.abs(x) <= 0.6 ? x : Math.sign(x) * (0.6 + 0.34 * Math.tanh((Math.abs(x) - 0.6) / 0.34));
        });
        master.connect(limiter).connect(context.destination);
        for (const side of ["L", "R"] as const) {
          buses[side] = context.createGain();
          buses[side].connect(master);
        }
        play.damp(damped);
        for (const [name, partials] of Object.entries(modes))
          bank[name] = sample(context, name, partials, random);
        bank.friction = context.createBuffer(1, context.sampleRate, context.sampleRate);
        let low = 0;
        const noise = bank.friction.getChannelData(0);
        for (let i = 0; i < noise.length; i++) {
          low += 0.055 * (random() * 2 - 1 - low);
          noise[i] = low;
        }
      }
      if (!enabled) await Promise.all([!take && resume(), ready]);
      if (enabled) play.slide(0, 0);
      enabled = !enabled;
      master.gain.setTargetAtTime(enabled ? 0.25 : 0, context.currentTime, 0.005);
      button.setAttribute("aria-pressed", String(enabled));
      button.title = enabled ? "Mute mechanical sounds" : "Enable mechanical sounds";
      if (enabled && !take) {
        voice("KeyF", 1.4, 0.9);
        voice("KeyFUp", 0.8, 0.9, 0, 0.09);
      }
    } catch {
      enabled = false;
      button.setAttribute("aria-pressed", "false");
      button.title = "Audio unavailable in this browser";
      button.disabled = true;
    }
  };
  play.preload = () => {
    void recorded().catch(() => {});
  };
  play.dispose = () => {
    enabled = false;
    button.onclick = null;
    if (!take && context) void (context as AudioContext).close();
  };
  return play;
}
