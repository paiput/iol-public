import type { GestureRecognizerResult } from "@mediapipe/tasks-vision";
import type { Action, Stage } from "../types";

type Gesture = Exclude<Action, "edit">;
type Pose = Gesture | "neutral" | "absent" | "unknown" | "mixed";

const minimumThumbScore = 0.65;
const thumbGraceMs = 200;
const maxFrameGapMs = 300;

function holdDuration(gesture: Gesture) {
  return gesture === "accept" ? 1000 : 650;
}

export interface Feedback {
  readonly gesture?: Gesture;
  readonly progress: number;
  readonly needsRelease?: boolean;
}

function palmDirection(points: GestureRecognizerResult["landmarks"][number], recognizedOpen: boolean) {
  const wrist = points[0];
  const middleKnuckle = points[9];
  const vertical = wrist.y - middleKnuckle.y;
  if (Math.abs(vertical) <= Math.abs(wrist.x - middleKnuckle.x)) return 0;
  const direction = Math.sign(vertical);
  const isOpen = recognizedOpen || [8, 12, 16, 20].every((tip) => {
    const knuckle = points[tip - 3];
    const joint = points[tip - 2];
    return (knuckle.y - joint.y) * direction > 0 && (joint.y - points[tip].y) * direction > 0;
  });
  return isOpen ? direction : 0;
}

export function classify({ gestures, landmarks }: GestureRecognizerResult): Pose {
  if (!landmarks.length) return "absent";
  const hands = landmarks.map((points, index) => {
    const category = gestures[index]?.[0];
    const name = category?.categoryName;
    if (name === "Thumb_Up" || name === "Thumb_Down") {
      if (category.score < minimumThumbScore) return "unknown";
      return name === "Thumb_Up" ? "accept" : "cancel";
    }
    if (name === "Closed_Fist" && category.score >= 0.8) return "neutral";
    const direction = palmDirection(points, name === "Open_Palm" && category.score >= 0.7);
    if (direction === 1) return "increase";
    if (direction === -1) return "decrease";
    return "unknown";
  });
  const [first, second] = hands;
  if (!second) return first === "decrease" ? "unknown" : first;
  if (first === "unknown" || second === "unknown") return "unknown";
  if (first !== second) return "mixed";
  return first === "increase" ? "increaseMore" : first;
}

export class GestureGate {
  private candidate?: Pose;
  private heldMs = 0;
  private lastFrame = 0;
  private lastMatch = 0;
  private needsRelease = false;

  requireRelease() {
    this.needsRelease = true;
    this.candidate = undefined;
  }

  private stabilize(pose: Pose, now: number): Pose {
    const sinceMatch = now - this.lastMatch;
    if (pose === "unknown" && sinceMatch <= thumbGraceMs &&
        (this.candidate === "accept" || this.candidate === "cancel")) {
      this.lastFrame = now;
      return this.candidate;
    }
    const paused = this.lastFrame !== this.lastMatch;
    if (pose !== this.candidate || sinceMatch > (paused ? thumbGraceMs : maxFrameGapMs)) {
      this.heldMs = 0;
    } else if (!paused) {
      this.heldMs += sinceMatch;
    }
    this.candidate = pose;
    this.lastFrame = this.lastMatch = now;
    return pose;
  }

  observe(detected: Pose, stage: Stage, now: number): Feedback {
    const reviewing = stage === "review";
    const pose = this.stabilize(detected, now);
    if (this.needsRelease && pose !== "cancel" && (reviewing || pose !== "accept")) {
      const released = reviewing ? pose === "increase" || pose === "increaseMore" : pose === "absent" || pose === "neutral";
      if (released && this.heldMs >= 400) this.needsRelease = false;
      return { progress: 0, needsRelease: this.needsRelease };
    }
    if (pose === "absent" || pose === "unknown" || pose === "neutral" || pose === "mixed" ||
        (reviewing && pose !== "accept" && pose !== "cancel")) return { progress: 0 };

    const progress = Math.min(1, this.heldMs / holdDuration(pose));
    if (progress === 1) this.requireRelease();
    return { gesture: pose, progress };
  }
}
