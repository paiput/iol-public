import type { GestureRecognizerResult } from "@mediapipe/tasks-vision";
import { describe, expect, it } from "vitest";
import { classify, GestureGate } from "./gestures";

function frame(directions: number[], categoryName = "None", score = 1, secondName = categoryName): GestureRecognizerResult {
  return {
    landmarks: directions.map((direction) => Array.from({ length: 21 }, (_, index) => ({
      x: 0.5, y: 0.5 - direction * index / 50, z: 0, visibility: 1,
    }))),
    gestures: directions.map((_, index) => [{ categoryName: index === 0 ? categoryName : secondName, score, index: 0, displayName: "" }]),
    worldLandmarks: [], handedness: [], handednesses: [],
  };
}

describe("gesture recognition", () => {
  it("distinguishes matching palms from one or two matching thumbs and rejects conflicts", () => {
    expect(classify(frame([1]))).toBe("increase");
    expect(classify(frame([1, 1]))).toBe("increaseMore");
    expect(classify(frame([-1, -1]))).toBe("decrease");
    expect(classify(frame([1, -1]))).toBe("mixed");
    expect(classify(frame([0, 0], "Thumb_Up", 0.9, "Thumb_Down"))).toBe("mixed");
    expect(classify(frame([0, 1], "Thumb_Up", 0.9, "Open_Palm"))).toBe("mixed");
    expect(classify(frame([0], "Thumb_Up", 0.6))).toBe("unknown");
    expect(classify(frame([0], "Thumb_Up", 0.7689))).toBe("accept");
    expect(classify(frame([0, 0], "Thumb_Up", 0.75))).toBe("accept");
    expect(classify(frame([0, 0], "Thumb_Down"))).toBe("cancel");
    expect(classify(frame([0], "Thumb_Down"))).toBe("cancel");
  });

  it("pauses a thumb hold for a brief uncertain result without counting it as confirmation time", () => {
    const gate = new GestureGate();
    for (let now = 0; now <= 800; now += 100) gate.observe("accept", "quantity", now);
    expect(gate.observe("unknown", "quantity", 900).progress).toBe(0.8);
    expect(gate.observe("accept", "quantity", 1000).progress).toBe(0.8);
    expect(gate.observe("accept", "quantity", 1200)).toEqual({ gesture: "accept", progress: 1 });
  });

  it("discards holds on conflicting gestures, lost hands and prolonged uncertainty", () => {
    for (const interruption of ["absent", "mixed", "unknown"] as const) {
      const gate = new GestureGate();
      for (let now = 0; now <= 800; now += 100) gate.observe("accept", "review", now);
      gate.observe(interruption, "review", 900);
      expect(gate.observe("accept", "review", interruption === "unknown" ? 1100 : 1000).progress).toBe(0);
    }
  });

  it("allows switching from a quantity adjustment to thumbs up, then requires a visible release", () => {
    const gate = new GestureGate();
    for (const now of [0, 250, 500, 750]) gate.observe("increaseMore", "quantity", now);
    for (let now = 1000; now < 2000; now += 100) gate.observe("accept", "quantity", now);
    expect(gate.observe("accept", "quantity", 2000).progress).toBe(1);
    for (let now = 2100; now <= 3300; now += 100) {
      expect(gate.observe(now === 3200 ? "unknown" : "accept", "review", now).needsRelease).toBe(true);
    }
    for (const now of [3400, 3600, 3800]) gate.observe("increaseMore", "review", now);
    expect(gate.observe("accept", "review", 3900)).toEqual({ gesture: "accept", progress: 0 });
  });

  it("cannot accept twice from a held thumb, lost tracking or a stalled frame", () => {
    const gate = new GestureGate();
    gate.observe("accept", "quantity", 0);
    expect(gate.observe("accept", "quantity", 1200).progress).toBe(0);
    for (let now = 1400; now <= 2200; now += 200) {
      expect(gate.observe("accept", "quantity", now).progress).toBe((now - 1200) / 1000);
    }
    for (let now = 2400; now <= 4800; now += 200) {
      const pose = now < 3000 || now > 3600 ? "accept" : "absent";
      expect(gate.observe(pose, "review", now).needsRelease).toBe(true);
    }
    for (const now of [5000, 5200, 5400]) gate.observe("increase", "review", now);
    for (let now = 5600; now < 6600; now += 200) gate.observe("accept", "review", now);
    expect(gate.observe("accept", "review", 6600)).toEqual({ gesture: "accept", progress: 1 });
  });

  it("allows immediate cancellation while waiting for release", () => {
    const gate = new GestureGate();
    gate.requireRelease();
    for (const now of [0, 250, 500]) gate.observe("cancel", "review", now);
    expect(gate.observe("cancel", "review", 750)).toEqual({ gesture: "cancel", progress: 1 });
  });
});
