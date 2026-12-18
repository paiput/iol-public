import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { gestureScript } from "./prepare-gestures.mjs";

const { alertThumb, simulation } = runInNewContext(gestureScript() + "\n({ alertThumb, simulation })");
const share = 1_000_000;

function hand(pose) {
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.6, confidence: 1 }));
  points[0].y = 0.9;
  if (pose === "open") {
    for (const finger of [8, 12, 16, 20]) {
      points[finger - 2].y = 0.45;
      points[finger].y = 0.3;
    }
  } else if (pose === "lowered") {
    points[4].x = 0.66;
  } else {
    points[4].y = pose === "up" ? 0.25 : 0.9;
  }
  return points;
}

function positioned(points, x, scale = 1) {
  return points.map((point) => ({
    ...point, x: x + (point.x - 0.5) * scale, y: 0.6 + (point.y - 0.6) * scale,
  }));
}

function pinch(y, gap = 0.01) {
  const points = hand("up");
  points[4] = { x: 0.5 - gap / 2, y, confidence: 1 };
  points[8] = { x: 0.5 + gap / 2, y, confidence: 1 };
  return points;
}

// A bent index meets the thumb in front of the palm. Offsets are in palm lengths.
function grip(y, size, gap = 0.26, aspectRatio = 4 / 3) {
  const points = [
    [0.12, 1.32],
    [-0.27, 1.05], [-0.4, 0.68], [-0.32, 0.31], [0, 0],
    [-0.16, 0.36], [-0.28, -0.08], [-0.06, -0.2], [gap, 0],
    [0.12, 0.32], [0.21, -0.2], [0.28, 0.01], [0.29, 0.21],
    [0.36, 0.41], [0.52, -0.06], [0.6, 0.15], [0.58, 0.35],
    [0.56, 0.55], [0.75, 0.21], [0.76, 0.4], [0.68, 0.54],
  ].map(([horizontal, vertical]) => ({
    x: 0.5 + horizontal * size / aspectRatio, y: y + vertical * size, confidence: 1,
  }));
  points[0].aspectRatio = aspectRatio;
  return points;
}

function camera(update) {
  let now = 0;
  return function hold(hands, frames = 1, interval = 100) {
    let result;
    for (let index = 0; index < frames; index++) {
      result = update("frame", hands, now += interval);
    }
    return result;
  };
}

test("the alert accepts once at one second despite reordered detections and small changes in palm size", () => {
  const update = alertThumb();
  const left = positioned(hand("up"), 0.25);
  for (let index = 0; index <= 20; index++) {
    const right = positioned(hand("down"), 0.75, index % 2 ? 1.04 : 0.98);
    const hands = index % 2 ? [right, left] : [left, right];
    const result = update(hands, index * 100, 1);
    assert.equal(result.handIndex, index % 2);
    assert.equal(result.handChanged, false);
    assert.equal(result.progress, index <= 10 ? index / 10 : 0);
    assert.equal(result.gesture, index <= 10 ? "accept" : undefined);
    assert.equal(result.accepted, index === 10);
    assert.equal(result.needsRelease, index >= 10);
  }
});

test("an alert revision blocks a held thumb through occlusion but allows a first gesture after a click", () => {
  const update = alertThumb();
  const up = [hand("up")];
  const hidden = hand("up");
  hidden[4].confidence = 0;
  update([], 0, 1);
  for (let now = 100; now <= 900; now += 200) {
    assert.equal(update(up, now, 2).progress, (now - 100) / 1000);
  }
  assert.equal(update([hidden], 1000, 2).progress, 0.8);
  for (let now = 1100; now <= 2500; now += 200) {
    const result = update(up, now, 3);
    assert.equal(result.accepted, false);
    assert.equal(result.progress, 0);
    assert.equal(result.needsRelease, true);
  }
  for (let now = 2600; now <= 3000; now += 100) update([], now, 3);
  for (let now = 3100; now <= 4100; now += 200) {
    assert.equal(update(up, now, 4).accepted, now === 4100);
  }
});

test("after acceptance only 400 continuous ms of a lowered thumb or empty frames unlock the alert", () => {
  for (const release of [[hand("lowered")], []]) {
    const update = alertThumb();
    const up = [hand("up")];
    let now = 0;
    const frame = (hands, revision, interval = 100) => update(hands, now += interval, revision);
    for (let index = 0; index <= 10; index++) assert.equal(frame(up, 1).accepted, index === 10);
    for (const hands of [up, [hand("down")], [pinch(0.5)], [hand("open"), hand("open")]]) {
      for (let index = 0; index < 7; index++) assert.equal(frame(hands, 2).needsRelease, true);
    }
    for (const interval of [100, 200, 100, 400, 200, 199]) {
      assert.equal(frame(release, 2, interval).needsRelease, true);
    }
    assert.equal(frame(release, 2, 1).needsRelease, false);
    for (let index = 0; index <= 10; index++) assert.equal(frame(up, 2).accepted, index === 10);
  }
});

test("brief uncertainty pauses an alert hold while a stalled camera or ambiguous palms discard it", () => {
  const update = alertThumb();
  const up = hand("up");
  const weak = hand("up");
  weak[4].confidence = 0.4;
  for (let now = 0; now <= 800; now += 200) update([up], now, 1);
  assert.equal(update([weak], 900, 1).progress, 0.8);
  assert.equal(update([up], 1000, 1).progress, 0.8);
  assert.equal(update([up], 1400, 1).progress, 0);
  for (let now = 1600; now <= 2200; now += 200) update([up], now, 1);
  assert.equal(update([up, up], 2300, 1).handIndex, -1);
  assert.equal(update([up], 2400, 1).progress, 0);
});

test("the closest hand alone controls the alert and cannot inherit another hand's hold or release", () => {
  const update = alertThumb();
  const front = positioned(hand("up"), 0.45);
  const back = positioned(hand("up"), 0.54, 0.8);
  for (let now = 0; now <= 1200; now += 100) {
    const other = positioned(hand(now < 800 ? "down" : "open"), 0.45);
    const result = update([back, other], now, 1);
    assert.equal(result.handIndex, 1);
    assert.equal(result.gesture, undefined);
    assert.equal(result.accepted, false);
  }
  for (let now = 1400; now <= 2200; now += 200) update([front, back], now, 1);
  const switched = update([back], 2400, 1);
  assert.equal(switched.handChanged, true);
  assert.equal(switched.progress, 0);
  for (let now = 2600; now <= 3400; now += 200) assert.equal(update([back], now, 1).accepted, now === 3400);
  const lowered = positioned(hand("lowered"), 0.54, 0.8);
  update([lowered], 3600, 1);
  update([lowered], 3800, 1);
  const next = [positioned(hand("lowered"), 0.25), back];
  assert.equal(update(next, 4000, 1).needsRelease, true);
  assert.equal(update(next, 4200, 1).needsRelease, true);
  assert.equal(update(next, 4400, 1).needsRelease, false);
  for (let now = 4600; now <= 5800; now += 200) {
    const returned = update([back], now, 1);
    assert.equal(returned.needsRelease, true);
    assert.equal(returned.accepted, false);
  }
});

test("vertical movement adjusts the initial quantity and releasing keeps the rounded estimate", () => {
  const hold = camera(simulation("GGAL", "100.005", "ARS", 20));
  const start = hold([pinch(0.6)]);
  assert.equal(start.pinching, true);
  assert.equal(start.pinchDelta, 0);
  assert.equal(start.quantity, 20);
  const rising = hold([pinch(0.4)]);
  const raised = hold([pinch(0.4)], 8);
  assert.ok(rising.quantity > 20 && rising.quantity < raised.quantity);
  assert.equal(raised.pinchDelta, raised.quantity - 20);
  assert.equal(hold([pinch(0.4)], 20).quantity, raised.quantity);
  const released = hold([hand("open")], 12);
  assert.equal(released.pinching, false);
  assert.equal(released.pinchDelta, 0);
  assert.equal(released.stage, "quantity");
  assert.equal(released.quantity, raised.quantity);
  assert.equal(released.total, Math.round(raised.quantity * 10000.5));
  assert.equal(hold([pinch(0.25)]).quantity, raised.quantity);
  const lowered = hold([pinch(0.45)], 8);
  assert.ok(lowered.pinchDelta < 0);
  assert.equal(lowered.pinchDelta, lowered.quantity - raised.quantity);
  assert.equal(lowered.quantity, 20);
});

test("short strokes select single units in either direction and longer strokes accelerate at a bounded rate", () => {
  for (const interval of [16, 33, 50, 100]) {
    for (const direction of [-1, 1]) {
      const hold = camera(simulation("GGAL", "100", "ARS", 100));
      const size = 0.14;
      const move = (palms) => hold([grip(0.4 - direction * palms * size, size)], 16, interval).pinchDelta;
      assert.equal(move(0), 0);
      assert.equal(move(0.2), direction);
      assert.equal(move(0.35), 2 * direction);
      const halfPalm = move(0.5) * direction;
      const onePalm = move(1) * direction;
      assert.ok(halfPalm >= 4 && halfPalm <= 5);
      assert.ok(onePalm > 2 * halfPalm);
      let previous = onePalm;
      for (const palms of [1.5, 2, 2.5]) {
        const delta = move(palms) * direction;
        assert.ok(delta - previous >= 9 && delta - previous <= 11);
        previous = delta;
      }
      assert.equal(move(2.5), previous * direction);
      for (const palms of [2, 1.5, 1, 0.5]) move(palms);
      assert.equal(move(0), 0);
    }
  }
});

test("regripping after a large adjustment allows one-unit corrections despite hand tremor", () => {
  const hold = camera(simulation("GGAL", "100", "ARS", 20));
  const size = 0.18;
  const frame = (y, gap = 0.2, frames = 1) => hold([grip(y, size, gap)], frames, 33);
  frame(0.6);
  frame(0.5, 0.2, 8);
  let quantity = frame(0.4, 0.2, 8).quantity;
  assert.ok(quantity > 30);
  for (const direction of [-1, 1]) {
    const start = direction < 0 ? 0.46 : 0.54;
    assert.equal(frame(start, 0.6).quantity, quantity);
    assert.equal(frame(start).pinchDelta, 0);
    const end = start - direction * size * 0.2;
    quantity += direction;
    assert.equal(frame(end, 0.2, 10).quantity, quantity);
    for (let index = 0; index < 90; index++) {
      const result = frame(end + size * 0.03 * Math.sin(index));
      assert.equal(result.quantity, quantity);
      assert.equal(result.pinchDelta, direction);
    }
    assert.equal(frame(end, 0.6).quantity, quantity);
  }
});

test("pinch thresholds account for camera aspect ratio and filter jitter at rest and between steps", () => {
  const hold = camera(simulation("GGAL", "100", "ARS", 10));
  assert.equal(hold([pinch(0.5, 0.07)]).pinching, false);
  assert.equal(hold([pinch(0.5)]).pinching, true);
  for (const y of [0.51, 0.49, 0.505, 0.5]) {
    const result = hold([pinch(y, 0.07)]);
    assert.equal(result.pinching, true);
    assert.equal(result.pinchDelta, 0);
  }
  const moved = hold([pinch(0.4)], 8);
  assert.ok(moved.quantity > 10);
  for (const y of [0.394, 0.396, 0.393, 0.397]) {
    assert.equal(hold([pinch(y)], 3).quantity, moved.quantity);
  }
  assert.equal(hold([pinch(0.4, 0.11)]).pinching, false);
});

test("the same physical stroke works at different distances and frame rates with noisy joints", () => {
  for (const [size, interval, aspectRatio] of [[0.11, 33, 4 / 3], [0.2, 50, 16 / 9], [0.32, 80, 4 / 3]]) {
    const hold = camera(simulation("GGAL", "100", "ARS", 20));
    const frame = (height, index) => {
      const points = grip(0.5 - height * size, size, 0.26 + 0.03 * Math.sin(index), aspectRatio);
      points[4].y += 0.004 * Math.sin(index);
      points[8].y += 0.005 * Math.cos(index);
      if (index % 7 === 3) points[9].y += size * 0.6;
      return hold([points], 1, interval);
    };
    for (let index = 0; index < 12; index++) {
      const resting = frame(0, index);
      assert.equal(resting.pinching, true);
      assert.equal(resting.quantity, 20);
    }
    let previousQuantity = 20;
    for (let index = 0; index <= 20; index++) {
      const rising = frame(index / 40, index);
      assert.equal(rising.pinching, true);
      assert.ok(rising.quantity === previousQuantity || rising.quantity === previousQuantity + 1);
      assert.ok(rising.quantity <= 24);
      previousQuantity = rising.quantity;
    }
    const raised = hold([grip(0.5 - size / 2, size, 0.26, aspectRatio)], 12, interval);
    assert.equal(raised.pinchDelta, 4);
    assert.equal(hold([grip(0.5, size, 0.26, aspectRatio)], 12, interval).quantity, 20);
  }
});

test("gradually lifting just the index to release and closing again elsewhere never moves the quantity", () => {
  const hold = camera(simulation("GGAL", "100", "ARS", 40));
  const size = 0.28;
  hold([grip(0.56, size, 0.1)], 4);
  const moved = hold([grip(0.42, size, 0.1)], 10);
  assert.ok(moved.quantity > 40);
  for (const y of [0.42, 0.54]) {
    const gaps = [0, 0.06, 0.12, 0.18, 0.24, 0.32, 0.4, 0.5, 0.7];
    for (const gap of y === 0.42 ? gaps : gaps.reverse()) {
      const points = grip(y, size, 0.1);
      points[8].y -= size * gap;
      const result = hold([points], 2, 50);
      assert.equal(result.quantity, moved.quantity);
      assert.equal(result.progress, 0);
    }
  }
  assert.equal(hold([grip(0.54, size, 0.1)], 6).pinchDelta, 0);
  assert.ok(hold([grip(0.54 + size / 4, size, 0.1)], 6).quantity < moved.quantity);
});

test("a single position spike and residual smoothing during release never change the displayed amount", () => {
  for (const interval of [16, 33, 50, 100]) {
    const hold = camera(simulation("GGAL", "100", "ARS", 30));
    const frame = (points) => hold([points], 1, interval);
    const size = 0.18;
    frame(grip(0.64, size, 0.15));
    assert.equal(frame(grip(0.23, size, 0.15)).quantity, 30);
    let moved;
    for (let index = 0; index <= 11; index++) {
      moved = frame(grip(0.64 - index * 0.012, size, 0.15));
    }
    assert.ok(moved.quantity > 30);
    for (let index = 1; index <= 9; index++) {
      const opening = grip(0.508, size, 0.15);
      opening[8].y -= size * index * 0.06;
      assert.equal(frame(opening).quantity, moved.quantity);
    }
  }
});

test("a brief tracking loss preserves grip tolerance but never applies motion across missing frames", () => {
  for (const loss of [[], [grip(0.5, 0.18)]]) {
    if (loss.length) loss[0][8].confidence = 0.1;
    const hold = camera(simulation("GGAL", "100", "ARS", 20));
    hold([grip(0.6, 0.18, 0.16)], 3, 40);
    const moved = hold([grip(0.5, 0.18, 0.16)], 5, 40);
    assert.equal(hold(loss, 2, 40).quantity, moved.quantity);
    const resumed = hold([grip(0.46, 0.18, 0.33)], 6, 40);
    assert.equal(resumed.pinching, true);
    assert.equal(resumed.quantity, moved.quantity);
    assert.equal(resumed.pinchDelta, 0);
    assert.ok(hold([grip(0.4, 0.18, 0.26)], 8, 40).quantity > resumed.quantity);
    hold([], 10, 40);
    assert.equal(hold([grip(0.4, 0.18, 0.33)]).pinching, false);
  }
});

test("lost or ambiguous tracking and stalled frames discard the old anchor", () => {
  const uncertain = pinch(0.2);
  uncertain[8].confidence = 0.1;
  for (const hands of [[], [uncertain], [pinch(0.2), pinch(0.5)], [pinch(0.2), hand("up")]]) {
    const hold = camera(simulation("GGAL", "100", "ARS", 20));
    hold([pinch(0.6)]);
    const moved = hold([pinch(0.45)], 4);
    const lost = hold(hands);
    assert.equal(lost.pinching, false);
    assert.equal(lost.pinchDelta, 0);
    assert.equal(lost.quantity, moved.quantity);
    const resumed = hold([pinch(0.2)]);
    assert.equal(resumed.pinching, true);
    assert.equal(resumed.quantity, moved.quantity);
    assert.equal(resumed.pinchDelta, 0);
    const stalled = hold([pinch(0.7)], 1, 800);
    assert.equal(stalled.quantity, moved.quantity);
    assert.equal(stalled.pinchDelta, 0);
  }
});

test("occluded fingertips allow a pinch but cannot authorize a decision", () => {
  const hold = camera(simulation("SPY", "700", "USD", 10));
  const hidden = (points) => {
    points[20].confidence = 0;
    return points;
  };
  hold([hidden(pinch(0.6))]);
  const raised = hold([hidden(pinch(0.4))], 5);
  assert.ok(raised.quantity > 10);
  assert.equal(hold([hand("up")], 10).progress, 0.9);
  const release = hold([hidden(hand("up"))], 18);
  assert.equal(release.quantity, raised.quantity);
  assert.equal(release.stage, "quantity");
  assert.equal(release.progress, 0);
  assert.equal(hold([hand("up")], 10).stage, "quantity");
});

test("pinch feedback reports the actual change at both quantity limits", () => {
  for (const [initial, y, limit] of [[2, 0.8, 1], [998, 0.2, 1000]]) {
    const hold = camera(simulation("GGAL", "100", "USD", initial));
    hold([pinch(0.5)]);
    const result = hold([pinch(y)], 6);
    assert.equal(result.quantity, limit);
    assert.equal(result.pinchDelta, limit - initial);
    assert.equal(hold([pinch(0.5)], 6).quantity, initial);
  }
});

test("releasing a pinch with curled fingers cannot imitate a thumb decision", () => {
  for (const pose of ["up", "down"]) {
    const hold = camera(simulation("GGAL", "100", "ARS"));
    const points = hand(pose);
    points[8].y = points[4].y + (pose === "up" ? 0.02 : -0.02);
    points[6].y = points[8].y;
    assert.equal(hold([points], 12).pinching, true);
    points[8].x += 0.12;
    const released = hold([points], 12);
    assert.equal(released.pinching, false);
    assert.equal(released.stage, "quantity");
    assert.equal(released.progress, 0);
  }
});

test("a one-second thumb hold confirms the adjusted quantity directly and keeps the rounded total", () => {
  const hold = camera(simulation("GGAL", "100.005", "ARS", 20));
  hold([pinch(0.6)]);
  const adjusted = hold([pinch(0.4)], 8);
  assert.ok(adjusted.quantity > 20);
  const thumbs = [hand("up")];
  hold(thumbs, 10);
  const pending = hold(thumbs, 1, 99);
  assert.equal(pending.stage, "quantity");
  assert.equal(pending.progress, 0.999);
  const confirmed = hold(thumbs, 1, 1);
  assert.equal(confirmed.stage, "confirmed");
  assert.equal(confirmed.quantity, adjusted.quantity);
  assert.equal(confirmed.total, adjusted.total);
  assert.equal(confirmed.needsRelease, false);
  assert.equal(confirmed.progress, 0);
});

test("a half-open pinch with curled fingers interrupts confirmation in either stage", () => {
  const partial = hand("up");
  partial[8].y = partial[4].y + 0.15;
  partial[6].y = partial[8].y;
  for (const stage of ["quantity", "review"]) {
    const update = simulation("GGAL", "100", "ARS", 6);
    const hold = camera(update);
    if (stage === "review") update("accept");
    assert.equal(hold([hand("open")], 6).needsRelease, false);
    assert.ok(hold([hand("up")], 10).progress > 0);
    const result = hold([partial], 14);
    assert.equal(result.stage, stage);
    assert.equal(result.progress, 0);
    assert.equal(hold([hand("up")], 10).stage, stage);
  }
});

test("open palms and indistinguishable overlapping hands cannot adjust quantity or authorize a decision", () => {
  const hold = camera(simulation("GGAL", "100", "ARS", 6));
  const open = hand("open");
  const inverted = open.map((point) => ({ ...point, y: 1 - point.y }));
  assert.equal(hold([open], 12).quantity, 6);
  assert.equal(hold([open, open], 20).quantity, 6);
  assert.equal(hold([inverted, inverted], 12).quantity, 6);
  const overlap = hold([hand("up"), hand("up")], 14);
  assert.equal(overlap.handIndex, -1);
  assert.equal(overlap.stage, "quantity");
});

test("the largest palm wins in camera coordinates even when its fingertips are hidden", () => {
  const hold = camera(simulation("GGAL", "100", "ARS"));
  const horizontal = positioned(hand("up"), 0.4);
  horizontal[0] = { x: 0.2, y: 0.6, confidence: 1, aspectRatio: 16 / 9 };
  horizontal[4].confidence = 0;
  const invalid = hand("down");
  invalid[0].confidence = 0;
  const hands = [invalid, positioned(hand("down"), 0.8), horizontal, positioned(hand("open"), 0.6, 0.5)];
  const hidden = hold(hands, 12);
  assert.equal(hidden.handIndex, 2);
  assert.equal(hidden.stage, "quantity");
  assert.equal(hidden.progress, 0);
  horizontal[4].confidence = 1;
  assert.equal(hold(hands, 11).stage, "confirmed");
});

test("ties and small changes of palm size preserve the same thumb across reordered detections", () => {
  const left = positioned(hand("up"), 0.25);
  const right = positioned(hand("down"), 0.75);
  for (const initial of [[left, right], [right, left]]) {
    const hold = camera(simulation("GGAL", "100", "ARS"));
    assert.equal(hold(initial).handIndex, initial.indexOf(left));
    for (let index = 1; index <= 10; index++) {
      const other = positioned(hand("down"), 0.75, index % 2 ? 1.04 : 0.98);
      const result = hold(index % 2 ? [other, left] : [left, other]);
      assert.equal(result.handIndex, index % 2);
      assert.equal(result.handChanged, false);
      assert.equal(result.stage, index === 10 ? "confirmed" : "quantity");
    }
  }
});

test("a new hand starts its own pinch at the displayed quantity without inheriting grip tolerance", () => {
  const hold = camera(simulation("GGAL", "100", "ARS", 20));
  const left = (y, gap) => positioned(grip(y, 0.24, gap), 0.25);
  const right = positioned(grip(0.25, 0.16), 0.75);
  hold([left(0.55), right]);
  const raised = hold([right, left(0.43)], 6);
  assert.ok(raised.quantity > 20);
  const switched = hold([right]);
  assert.equal(switched.handChanged, true);
  assert.equal(switched.pinching, true);
  assert.equal(switched.pinchDelta, 0);
  assert.equal(hold([right], 5).quantity, raised.quantity);
  assert.equal(hold([], 1, 40).handIndex, -1);
  const returned = hold([left(0.55, 0.35)], 1, 40);
  assert.equal(returned.handChanged, true);
  assert.equal(returned.pinching, false);
  assert.equal(returned.quantity, raised.quantity);
});

test("switching hands requires a full second from the new closest thumb", () => {
  const hold = camera(simulation("GGAL", "100", "ARS", 6));
  const left = positioned(hand("up"), 0.25);
  const right = positioned(hand("up"), 0.75, 1.25);
  assert.ok(hold([left], 10).progress > 0);
  const switched = hold([left, right]);
  assert.equal(switched.handChanged, true);
  assert.equal(switched.progress, 0);
  assert.equal(switched.stage, "quantity");
  assert.equal(hold([left, right], 9).stage, "quantity");
  assert.equal(hold([left, right]).stage, "confirmed");
});

test("switching hands restarts release time and the review gate after a click", () => {
  const update = simulation("GGAL", "100", "ARS", 6);
  const hold = camera(update);
  const left = positioned(hand("up"), 0.25);
  const right = positioned(hand("up"), 0.75, 1.25);
  assert.equal(update("accept").stage, "review");
  const lowered = positioned(hand("lowered"), 0.25);
  hold([positioned(hand("lowered"), 0.75, 1.25)], 4);
  assert.equal(hold([lowered]).needsRelease, true);
  assert.equal(hold([lowered], 4).needsRelease, false);
  assert.ok(hold([left], 10).progress > 0);
  const blocked = hold([right], 15);
  assert.equal(blocked.stage, "review");
  assert.equal(blocked.needsRelease, true);
  assert.equal(blocked.progress, 0);
  assert.equal(hold([], 5).needsRelease, false);
  assert.equal(hold([right], 11).stage, "confirmed");
});

test("a nearby second thumb cannot finish the purchase when the first hand disappears", () => {
  const front = positioned(hand("up"), 0.45);
  const back = positioned(hand("up"), 0.54, 0.8);
  for (const stage of ["quantity", "review"]) {
    const update = simulation("GGAL", "100", "ARS");
    const hold = camera(update);
    if (stage === "review") update("accept");
    hold([positioned(hand("lowered"), 0.45), back], 5);
    assert.ok(hold([front, back], 10).progress > 0);
    const remaining = hold([back]);
    assert.equal(remaining.handChanged, true);
    assert.equal(remaining.stage, stage);
    assert.equal(remaining.needsRelease, stage === "review");
    assert.equal(remaining.progress, 0);
  }
});

test("a held thumb, weak frames, brief absences and pinches cannot unlock review after a click", () => {
  const update = simulation("GGAL", "105.55", "ARS", 6);
  const hold = camera(update);
  const thumbs = [hand("up")];
  assert.equal(hold(thumbs, 9).stage, "quantity");
  assert.equal(hold([pinch(0.4)]).progress, 0);
  assert.equal(hold(thumbs, 10).stage, "quantity");
  const review = update("accept");
  assert.equal(review.stage, "review");
  assert.equal(review.needsRelease, true);
  const uncertain = hand("lowered");
  uncertain[4].confidence = 0.4;
  for (const hands of [thumbs, [uncertain], [pinch(0.6)], [pinch(0.25)], [hand("up"), hand("down")]]) {
    const blocked = hold(hands, 15);
    assert.equal(blocked.needsRelease, true);
    assert.equal(blocked.progress, 0);
    assert.equal(blocked.pinching, false);
    assert.equal(blocked.quantity, 6);
  }
  assert.equal(hold([], 4).needsRelease, true);
  assert.equal(hold([], 1, 500).needsRelease, true);
  assert.equal(hold([hand("lowered")], 4).needsRelease, true);
  assert.equal(hold([pinch(0.4)]).needsRelease, true);
  assert.equal(hold([hand("lowered")], 4).needsRelease, true);
  assert.equal(hold(thumbs, 20).stage, "review");
});

test("lowering the thumb or removing the hand for 400 ms allows a fresh one-second confirmation", () => {
  for (const release of [[hand("lowered")], []]) {
    const update = simulation("GGAL", "105.55", "ARS", 6);
    const hold = camera(update);
    const thumbs = [hand("up")];
    assert.equal(update("accept").needsRelease, true);
    assert.equal(hold(release, 4).needsRelease, true);
    assert.equal(hold(release).needsRelease, false);
    assert.equal(hold(thumbs, 10).stage, "review");
    assert.equal(hold([pinch(0.3)], 6).progress, 0);
    assert.equal(hold(thumbs, 10).stage, "review");
    const result = hold(thumbs);
    assert.equal(result.stage, "confirmed");
    assert.equal(result.quantity, 6);
    assert.equal(result.total, 63330);
  }
});

test("overlapping opposed thumbs cannot advance a purchase and the closest down thumb cancels it", () => {
  for (const stage of ["quantity", "review"]) {
    const update = simulation("GGAL", "100", "USD");
    const hold = camera(update);
    assert.equal(hold([hand("up"), hand("down")], 16).stage, "quantity");
    if (stage === "review") assert.equal(update("accept").needsRelease, true);
    const hands = [positioned(hand("up"), 0.25, 0.6), positioned(hand("down"), 0.75)];
    assert.equal(hold(hands, 7).stage, stage);
    assert.equal(hold(hands).stage, "cancelled");
    assert.equal(update("accept").stage, "cancelled");
  }
});

test("buttons interrupt a pinch, allow editing and keep the typed quantity and final rounding", () => {
  const update = simulation("BTC", "100.005", "ARS", 10);
  const hold = camera(update);
  assert.deepEqual({ ...update("initial", [], 0) }, {
    stage: "quantity", quantity: 10, total: 100005, progress: 0, needsRelease: false, pinching: false, pinchDelta: 0,
    handIndex: -1, handChanged: false, step: 1, minimum: 1, maximum: 1000,
  });
  hold([pinch(0.3)]);
  const decreased = update("decrease", [], 0);
  assert.equal(decreased.quantity, 9);
  assert.equal(decreased.pinching, false);
  assert.equal(decreased.pinchDelta, 0);
  assert.equal(hold([pinch(0.6)]).quantity, 9);
  assert.equal(update("accept", [], 0).total, 90005);
  assert.equal(update("edit", [], 0).stage, "quantity");
  assert.equal(update("increase", [], 0).quantity, 10);
  assert.equal(update("increaseMore", [], 0).quantity, 15);
  assert.equal(update("accept", [], 0).stage, "review");
  assert.equal(update("accept", [], 0).stage, "confirmed");
});

test("cycling fractional steps preserves the typed remainder through adjustments, review and editing", () => {
  const initial = 1_234_567;
  const update = simulation("BTC", "50000.005", "USD", initial, share);
  const start = update("initial");
  assert.equal(start.step, 10_000);
  assert.equal(start.minimum, 1);
  assert.equal(start.maximum, 1000 * share);
  for (const step of [100_000, share, 1, 100, 1_000, 10_000]) {
    const changed = update("cycleStep");
    assert.equal(changed.step, step);
    assert.equal(changed.quantity, initial);
    assert.equal(changed.total, start.total);
    assert.equal(update("increase").quantity, initial + step);
    assert.equal(update("decrease").quantity, initial);
  }
  assert.equal(update("accept").stage, "review");
  assert.equal(camera(update)([], 5).needsRelease, false);
  const review = update("cycleStep");
  assert.equal(review.stage, "review");
  assert.equal(review.needsRelease, false);
  assert.equal(review.step, start.step);
  assert.equal(update("increase").quantity, initial);
  assert.equal(update("edit").quantity, initial);
  assert.equal(update("increaseMore").quantity, initial + 5 * start.step);
  update("accept");
  const confirmed = update("accept");
  assert.equal(confirmed.stage, "confirmed");
  assert.deepEqual(update("cycleStep"), confirmed);
});

test("the initial step fits small drafts and skips steps that round below one cent", () => {
  for (const [quantity, step] of [[5_000, 1_000], [999, 100], [99, 1], [1, 1]]) {
    const update = simulation("BTC", "5000", "USD", quantity, share);
    assert.equal(update("initial").step, step);
    assert.equal(update("increase").quantity, quantity + step);
  }
  const stock = simulation("GGAL", "100", "ARS", share, share);
  assert.equal(stock("initial").minimum, 50);
  assert.deepEqual(Array.from({ length: 5 }, () => stock("cycleStep").step), [100_000, share, 100, 1_000, 10_000]);
  const cheap = simulation("GGAL", "0.01", "ARS", share, share);
  assert.equal(cheap("initial").step, share);
  assert.equal(cheap("cycleStep").step, share);
  const lowered = cheap("decrease");
  assert.equal(lowered.minimum, 500_000);
  assert.equal(lowered.quantity, lowered.minimum);
  assert.equal(cheap("decrease").total, 1);
});

test("pinching uses the selected step, restarts after cycling and reports only the actual change at limits", () => {
  const initial = 1_234_567;
  const update = simulation("BTC", "50000", "USD", initial, share);
  const hold = camera(update);
  const move = (palms) => hold([grip(0.4 - palms * 0.14, 0.14)], 16, 33);
  move(0);
  assert.equal(move(0.2).pinchDelta, 10_000);
  assert.equal(move(0.5).pinchDelta, 40_000);
  assert.equal(move(0).quantity, initial);
  assert.equal(update("cycleStep").pinching, false);
  assert.equal(update("cycleStep").step, share);
  assert.equal(move(0).pinchDelta, 0);
  assert.equal(move(-0.2).quantity, 234_567);
  const lowered = move(-0.35);
  assert.equal(lowered.quantity, 1);
  assert.equal(lowered.pinchDelta, 1 - initial);
  assert.equal(move(0).quantity, initial);

  const nearLimit = camera(simulation("BTC", "50000", "USD", 1000 * share - 7, share));
  nearLimit([pinch(0.5)]);
  assert.equal(nearLimit([pinch(0.4)], 6).pinchDelta, 7);
  assert.equal(nearLimit([pinch(0.5)], 6).pinchDelta, 0);
});

test("totals round once after multiplying fractional prices and quantities and stay safe at the upper bound", () => {
  const update = simulation("GGAL", "100.005", "ARS", 500_000, share);
  assert.equal(update("initial").total, 5_000);
  update("cycleStep");
  update("cycleStep");
  assert.equal(update("increase").total, 15_001);
  assert.equal(update("accept").total, 15_001);
  assert.equal(update("accept").total, 15_001);

  const expensive = simulation("BTC", "90071992547.409915", "ARS", 999_999_990, share);
  const limit = expensive("increase");
  assert.equal(limit.maximum, 999_999_999);
  assert.equal(limit.quantity, limit.maximum);
  assert.ok(Number.isSafeInteger(limit.total));
  const fraction = simulation("BTC", "90071992547409910", "ARS", 1_000, share);
  assert.equal(fraction("initial").maximum, 1_000);
  assert.equal(fraction("accept").total, Number.MAX_SAFE_INTEGER);
  assert.equal(fraction("accept").stage, "confirmed");
});

test("invalid prices, quantities, scales and zero or unsafe rounded totals cannot start a simulation", () => {
  for (const price of ["", "-1", "0", "1.2.3", "1e3", "0.004999", null]) {
    assert.throws(() => simulation("BTC", price, "USD", share, share));
  }
  for (const quantity of [0, -1, 0.5, NaN, 1000 * share + 1]) {
    assert.throws(() => simulation("BTC", "50000", "USD", quantity, share));
  }
  for (const scale of [0, 0.5, NaN]) {
    assert.throws(() => simulation("BTC", "50000", "USD", 1, scale));
  }
  assert.throws(() => simulation("GGAL", "4999.999", "ARS", 1, share));
  assert.throws(() => simulation("BTC", "90071992547.409915", "ARS", 1000 * share, share));
});
