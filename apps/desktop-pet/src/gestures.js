// Vision normalizes each axis separately on the camera feed.
const defaultAspectRatio = 640 / 480;
const handSwitchRatio = 1.12;
const pinchEnterRatio = 0.3;
const pinchExitRatio = 0.45;
const decisionGapRatio = 0.55;
const frameTimeoutMs = 300;
const thumbReleaseMs = 400;
const pinchGraceMs = 160;
const pinchSmoothingMs = 45;
const pinchDeadZone = 0.05;
const wristNoiseFloor = 0.015;
const fineTravelPalms = 0.25;
const fineUnitsPerPalm = 8;
const maxUnitsPerPalm = 20;
const maxPalmsPerSecond = 8;

function median(first, second, third) {
  return Math.max(Math.min(first, second), Math.min(Math.max(first, second), third));
}

// Vision gives us the same 21 joints as MediaPipe, but no gesture categories.
// A thumb must extend vertically beyond curled fingers to count as a decision.
function readThumb(points, span, palmSize, aspectRatio) {
  const tip = points[4];
  const base = points[2];
  if (Math.min(tip.confidence, base.confidence, points[8].confidence) < 0.65) return { pose: "unknown" };
  const height = base.y - tip.y;
  if (Math.abs(height) <= 0.25 * palmSize) return { pose: "neutral", released: true };
  const direction = Math.sign(height);
  if (Math.abs(height) < 1.25 * Math.abs(tip.x - base.x) * aspectRatio ||
      Math.abs(height) < 0.5 * palmSize || (points[8].y - tip.y) * direction < decisionGapRatio * palmSize) {
    return { pose: "neutral" };
  }
  const curled = [8, 12, 16, 20].every((finger) =>
    (points[finger].y - tip.y) * direction > 0.25 * palmSize && span(finger, 0) <= 1.1 * span(finger - 2, 0)
  );
  if (!curled) return { pose: "neutral" };
  return { pose: height > 0 ? "accept" : "cancel" };
}

function visible(point) {
  return point?.confidence >= 0.25 && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

function readPalm(points, handIndex) {
  if (points.length !== 21 || !visible(points[0]) || !visible(points[9])) return;
  const aspectRatio = points[0].aspectRatio ?? defaultAspectRatio;
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) return;
  const span = (first, second) => Math.hypot(
    (points[first].x - points[second].x) * aspectRatio, points[first].y - points[second].y,
  );
  // A single misplaced knuckle must not turn a closed pinch into a release.
  const middle = span(0, 9);
  const palmSize = median(
    visible(points[5]) ? span(0, 5) : middle, middle, visible(points[13]) ? span(0, 13) : middle,
  );
  if (palmSize < 0.05) return;
  return { handIndex, points, aspectRatio, span, palmSize, x: points[0].x * aspectRatio, y: points[0].y };
}

function palmDistance(first, second) {
  return Math.hypot(first.x - second.x, first.y - second.y, 2 * (first.palmSize - second.palmSize))
    / Math.min(first.palmSize, second.palmSize);
}

function matchPalm(reference, palms) {
  let tracked;
  let bestDistance = 0.8;
  for (const palm of palms) {
    const distance = palmDistance(reference, palm);
    if (distance < bestDistance) {
      bestDistance = distance;
      tracked = palm;
    }
  }
  return tracked;
}

function selectHand(hands, previous) {
  const palms = hands.map(readPalm).filter(Boolean).sort((a, b) =>
    b.palmSize - a.palmSize || a.x - b.x || a.y - b.y
  );
  const [largest] = palms;
  if (!largest) return;
  const tracked = previous && matchPalm(previous.hand, palms);
  const hand = tracked && largest.palmSize <= tracked.palmSize * handSwitchRatio ? tracked : largest;
  // Indistinguishable overlapping palms cannot safely own a gesture.
  if (palms.some((other) => other !== hand && palmDistance(hand, other) < 0.1)) return;
  // Match in both directions so a nearby bystander cannot inherit a disappearing hand's hold.
  const handChanged = Boolean(previous && (hand !== tracked || matchPalm(hand, previous.palms) !== previous.hand));
  return { hand, palms, handChanged };
}

function readFrame(hand, stage) {
  if (!hand) return { pose: "unknown", lost: true };
  const { points, aspectRatio, span, palmSize } = hand;
  if (!visible(points[4]) || !visible(points[8])) return { pose: "unknown", lost: true };
  const gap = span(4, 8) / palmSize;
  if (stage === "quantity" && gap <= pinchExitRatio) {
    return { pose: "neutral", sample: { gap, palmSize, thumbY: points[4].y, indexY: points[8].y, wristY: points[0].y } };
  }
  // A partial pinch must interrupt a thumb hold, even during review.
  if (gap <= decisionGapRatio) return { pose: "neutral" };
  if (!points.every(visible)) return { pose: "unknown" };
  return readThumb(points, span, palmSize, aspectRatio);
}

// Desktop review accepts a lowered thumb or a continuously empty frame. A pinch,
// uncertain tracking or a stalled camera cannot contribute to the release time.
function trackRelease(previous, frame, now) {
  if (!frame.released) return undefined;
  const continuous = previous && previous.pose === frame.pose && now >= previous.time &&
    now - previous.time <= frameTimeoutMs;
  return { pose: frame.pose, time: now, since: continuous ? previous.since : now };
}

function alertThumb() {
  let gate = new GestureGate();
  let previousSelection;
  let previousRevision;
  let release;
  let hasRaisedThumb = false;
  let needsRelease = false;
  let isReleaseHandSpecific = false;

  return function update(hands, nowMs, revision) {
    const selection = selectHand(hands, previousSelection);
    const handChanged = selection?.handChanged ?? false;
    const trackingChanged = handChanged || (!selection && hands.length > 1);
    const revisionChanged = revision !== previousRevision;
    // A click during a hold must not turn the same thumb into a new decision, even through a dropout.
    if (revisionChanged && hasRaisedThumb) needsRelease = true;
    if (trackingChanged && isReleaseHandSpecific) needsRelease = true;
    if (revisionChanged || trackingChanged) {
      gate = new GestureGate();
      release = undefined;
    }
    previousRevision = revision;
    if (selection) previousSelection = selection;

    const frame = hands.length ? readFrame(selection?.hand, "review") : { pose: "absent", released: true };
    if (frame.pose === "accept") hasRaisedThumb = true;
    release = trackRelease(release, frame, nowMs);
    if (release && nowMs - release.since >= thumbReleaseMs) {
      // A lowered hand cannot unlock a different thumb that stayed raised behind it.
      if (frame.pose === "absent") {
        previousSelection = undefined;
        isReleaseHandSpecific = false;
      } else if (needsRelease) {
        isReleaseHandSpecific = true;
      }
      hasRaisedThumb = false;
      needsRelease = false;
    }

    const pose = frame.pose === "cancel" ? "neutral" : frame.pose;
    const { progress, gesture } = needsRelease ? { progress: 0 } : gate.observe(pose, "review", nowMs);
    const accepted = progress === 1;
    if (accepted) {
      needsRelease = true;
      gate = new GestureGate();
    }
    return { handIndex: selection?.hand.handIndex ?? -1, handChanged, progress, gesture, accepted, needsRelease };
  };
}

function pinchUnitDelta(movement) {
  const travel = Math.max(0, Math.abs(movement) - pinchDeadZone);
  const extraTravel = Math.max(0, travel - fineTravelPalms);
  // Keep the first two units linear, then increase the slope smoothly toward the cap.
  const extraUnits = (maxUnitsPerPalm - fineUnitsPerPalm) * extraTravel ** 2 / (extraTravel + fineTravelPalms);
  return Math.sign(movement) * (fineUnitsPerPalm * travel + extraUnits);
}

function trackPinch(previous, { sample, lost }, now, quantity) {
  const elapsed = previous ? now - previous.time : Infinity;
  if (elapsed < 0 || elapsed > frameTimeoutMs) previous = undefined;
  // Only the wider grip tolerance survives a short dropout. Never integrate unseen movement.
  if (lost && previous && elapsed <= pinchGraceMs) return { ...previous, lost: true };
  if (!sample) return undefined;
  if (!previous || previous.lost) {
    if (sample.gap > pinchEnterRatio && (!previous || elapsed > pinchGraceMs)) return undefined;
    return { anchor: sample, anchorQuantity: quantity, sample, displacement: 0, movement: 0, time: now, steps: 0 };
  }

  const { anchor } = previous;
  // Stop the filter as soon as the fingers separate over a stationary wrist.
  // Otherwise a quick release can still spend several frames catching up.
  const wristTravel = Math.abs(sample.wristY - previous.sample.wristY);
  if (sample.gap > previous.sample.gap && wristTravel < Math.max(wristNoiseFloor, pinchDeadZone * anchor.palmSize)) {
    return { ...previous, time: now, sample };
  }
  // Use the motion shared by the fingertips and wrist. Opening just one finger
  // moves the midpoint of the pinch even when the hand stays perfectly still.
  const displacement = median(
    anchor.thumbY - sample.thumbY, anchor.indexY - sample.indexY, anchor.wristY - sample.wristY,
  ) / anchor.palmSize;
  // Large jumps need a second nearby observation before moving the estimate.
  if (Math.abs(displacement - previous.displacement) > maxPalmsPerSecond * elapsed / 1000) {
    return { ...previous, time: now, displacement };
  }
  if (Math.abs(displacement - previous.movement) < pinchDeadZone) {
    return { ...previous, time: now, sample, displacement };
  }
  const weight = 1 - Math.exp(-elapsed / pinchSmoothingMs);
  const movement = previous.movement + weight * (displacement - previous.movement);
  const delta = pinchUnitDelta(movement);
  // Keep hysteresis in whole steps even when a limit clips the last one.
  const steps = Math.abs(delta - previous.steps) < 0.75
    ? previous.steps
    : Math.sign(delta) * Math.round(Math.abs(delta));
  return { ...previous, time: now, sample, displacement, movement, steps };
}

function simulationTerms(price, scale) {
  if (scale !== 1 && scale !== 1_000_000) throw new Error("Invalid quantity scale");
  if (typeof price !== "string" || !/^\d+(?:\.\d+)?$/.test(price)) throw new Error("Invalid simulation price");
  const [whole, fraction = ""] = price.split(".");
  const numerator = BigInt(whole + fraction) * 100n;
  if (numerator === 0n) throw new Error("Invalid simulation price");
  const denominator = 10n ** BigInt(fraction.length) * BigInt(scale);
  const total = (units) => Number((BigInt(units) * numerator + denominator / 2n) / denominator);
  // Inverting the same half-up rule keeps both limits valid even for fractional cents.
  const firstQuantityFor = (cents) => (cents * denominator - denominator / 2n + numerator - 1n) / numerator;
  const minimum = Number(firstQuantityFor(1n));
  const maximum = Math.min(1000 * scale, Number(firstQuantityFor(BigInt(Number.MAX_SAFE_INTEGER) + 1n) - 1n));
  const candidates = scale === 1 ? [1] : [1, 100, 1_000, 10_000, 100_000, 1_000_000];
  const steps = candidates.filter((step) => step >= minimum && step <= maximum);
  if (!steps.length) throw new Error("No valid simulation step");
  const priceBasis = steps.at(-1);
  const priceMinor = total(priceBasis);
  const estimate = (units) => ({ priceMinor, priceBasis, feesMinor: 0, totalMinor: total(units) });
  return { minimum, maximum, steps, estimate };
}

function simulation(symbol, price, currency, quantity = 1, scale = 1) {
  const { minimum, maximum, steps, estimate } = simulationTerms(price, scale);
  if (!Number.isSafeInteger(quantity) || quantity < minimum || quantity > maximum) {
    throw new Error("Invalid simulation quantity");
  }
  let step = steps.filter((size) => size <= quantity && size <= scale / 100).at(-1) ?? steps[0];
  const context = {
    sessionKey: "simulation",
    instrumentId: symbol,
    symbol,
    currency,
    minimum,
    maximum,
    // Editing must preserve every millionth, independently of the selected adjustment step.
    step: 1,
    estimate,
  };
  let gate = new GestureGate();
  let needsRelease = false;
  let release;
  let pinch;
  let previousSelection;
  let state = startPurchase({ ...context, minimum: quantity });
  const buttonSteps = { decrease: -1, increase: 1, increaseMore: largeStepCount };
  function adjustQuantity(anchor, count) {
    const next = Math.max(minimum, Math.min(maximum, anchor + count * step));
    if (next !== state.draft.quantity) state = startPurchase({ ...context, minimum: next });
  }
  function resetGestures() {
    gate = new GestureGate();
    needsRelease = state.stage === "review";
    release = undefined;
    pinch = undefined;
  }
  function applyAction(action, isCameraAction) {
    if (action === "cycleStep") {
      if (state.stage !== "quantity") return;
      step = steps[(steps.indexOf(step) + 1) % steps.length];
    } else if (state.stage === "quantity" && Object.hasOwn(buttonSteps, action)) {
      adjustQuantity(state.draft.quantity, buttonSteps[action]);
    } else {
      state = transition(state, action, context);
      if (isCameraAction && action === "accept" && state.stage === "review" && !state.hasQuoteChanged) {
        state = transition(state, "accept", context);
      }
    }
    resetGestures();
  }
  return function update(action, hands, now) {
    let feedback = {};
    let selection;
    const isCameraAction = action === "frame";
    if (isCameraAction) {
      selection = selectHand(hands, previousSelection);
      if (selection?.handChanged || (!selection && hands.length > 1)) resetGestures();
      if (selection) previousSelection = selection;
      const frame = hands.length ? readFrame(selection?.hand, state.stage) : { pose: "absent", lost: true, released: true };
      pinch = trackPinch(pinch, frame, now, state.draft.quantity);
      if (pinch) adjustQuantity(pinch.anchorQuantity, pinch.steps);
      release = trackRelease(release, frame, now);
      if (release && now - release.since >= thumbReleaseMs) {
        needsRelease = false;
        if (frame.pose === "absent") previousSelection = undefined;
      }
      const pose = needsRelease && frame.pose === "accept" ? "neutral" : frame.pose;
      feedback = gate.observe(pose, state.stage, now);
      action = feedback.progress === 1 ? feedback.gesture : undefined;
    } else {
      pinch = undefined;
    }
    if (action && action !== "initial") {
      applyAction(action, isCameraAction);
      feedback = {};
    }
    const pinching = Boolean(pinch && !pinch.lost);
    return {
      stage: state.stage,
      quantity: state.draft.quantity,
      step,
      minimum,
      maximum,
      total: state.draft.totalMinor,
      handIndex: selection?.hand.handIndex ?? -1,
      handChanged: selection?.handChanged ?? false,
      pinching,
      pinchDelta: pinching ? state.draft.quantity - pinch.anchorQuantity : 0,
      progress: 0,
      needsRelease,
      ...feedback,
    };
  };
}
