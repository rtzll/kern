import assert from "node:assert/strict";
import { checkProperty, gen } from "@anomaly/tear/pbt";
import { contactSensor } from "./stroke.ts";

const frame = gen.record({
  depth: gen.constantFrom(0, 0.49, 0.5, 0.51, 0.6, 0.61, 0.62, 1),
  elapsed: gen.constantFrom(0, 1, 8, 16, 33, 34, 35, 1000),
  reduced: gen.bool(),
});

const report = checkProperty(
  { name: "cutaway contact", seed: 42, maxRuns: 250, testCommand: "npm run simulate" },
  gen.array(frame, { minLength: 1, maxLength: 80 }),
  (frames) => {
    const sensor = contactSensor();
    let now = 0;
    let closed = false;
    let registered = false;
    let deadline = Infinity;
    for (const { depth, elapsed, reduced } of frames) {
      now += elapsed;
      const previous: boolean = closed;
      if (depth >= 0.61) closed = true;
      if (depth <= 0.5) closed = false;
      // A reversal cancels a pending change. Only consecutive samples on
      // the same side of the latch count toward the debounce interval.
      if (closed === registered) deadline = Infinity;
      else if (closed !== previous) deadline = now + 34;
      if (reduced || now >= deadline) {
        registered = closed;
        deadline = Infinity;
      }
      assert.deepEqual(sensor.sample(depth, now, reduced), {
        closed,
        registered,
        snapped: previous !== closed,
        pending: deadline !== Infinity,
      });
    }
    // Let any bounce settle, then release fully.
    sensor.sample(0, now, false);
    assert.deepEqual(sensor.sample(0, now + 34, false), {
      closed: false,
      registered: false,
      snapped: false,
      pending: false,
    });
  },
);
console.log(`Cutaway contact: ${report.runs} sequences, seed ${report.seed}`);
