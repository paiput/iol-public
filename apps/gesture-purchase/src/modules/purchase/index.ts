import { createDialog } from "./components/dialog";
import { startCamera } from "./services/camera";
import { GestureGate } from "./services/gestures";
import { isSameContext, startPurchase, transition } from "./services/purchase";
import type { Action, PurchaseContext, PurchaseDraft, PurchaseState } from "./types.js";

export type { Estimate, PurchaseContext, PurchaseDraft } from "./types.js";

export interface PurchaseOptions {
  readonly visionBaseUrl?: string;
  readonly getContext: () => PurchaseContext | null;
  readonly onConfirmed?: (draft: PurchaseDraft) => void;
  readonly onUnavailable?: () => void;
}

let closeActive: (() => void) | undefined;

export function bindPurchase(trigger: HTMLElement, options: PurchaseOptions, assets: URL) {
  let closeOwned: (() => void) | undefined;

  function open() {
    if (closeActive || document.hidden) return;
    let initial: PurchaseContext;
    let state: PurchaseState;
    try {
      const context = options.getContext();
      if (!context) return options.onUnavailable?.();
      initial = { ...context };
      state = startPurchase(initial);
    } catch {
      options.onUnavailable?.();
      return;
    }

    const view = createDialog(initial, dispatch);
    const gate = new GestureGate();
    const lifetime = new AbortController();
    let camera: AbortController | undefined;
    const contextCheck = window.setInterval(checkContext, 500);

    function close() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      window.clearInterval(contextCheck);
      camera?.abort();
      view.remove();
      closeActive = closeOwned = undefined;
    }

    function unavailable() {
      close();
      options.onUnavailable?.();
    }

    function checkContext() {
      try {
        const current = options.getContext();
        if (trigger.isConnected && current && isSameContext(initial, current)) return current;
      } catch {
        return unavailable();
      }
      unavailable();
    }

    function dispatch(action: Action) {
      if (!view.dialog.open || state.stage === "confirmed") return;
      if (document.hidden) return close();
      const current = checkContext();
      if (!current) return;
      try {
        state = transition(state, action, current);
      } catch {
        return unavailable();
      }
      if (state.stage === "cancelled") return close();
      gate.requireRelease();
      view.render(state);
      if (state.stage === "confirmed") {
        camera?.abort();
        options.onConfirmed?.(state.draft);
      }
    }

    function connectCamera() {
      camera?.abort();
      camera = new AbortController();
      view.cameraStatus("Iniciando cámara y detector…");
      void startCamera({
        video: view.video, canvas: view.canvas, assets, signal: camera.signal,
        onFrame(pose, now, handCount) {
          const feedback = gate.observe(pose, state.stage, now);
          view.showGesture(feedback, state, handCount, pose === "mixed");
          if (feedback.gesture && feedback.progress === 1) dispatch(feedback.gesture);
        },
        onError(message) {
          camera?.abort();
          view.cameraStatus(message, true);
        },
      });
    }

    closeActive = closeOwned = close;
    const { signal } = lifetime;
    view.dialog.addEventListener("close", close, { signal });
    view.retry.addEventListener("click", connectCamera, { signal });
    window.addEventListener("pagehide", close, { signal });
    document.addEventListener("visibilitychange", () => { if (document.hidden) close(); }, { signal });
    view.render(state);
    view.dialog.showModal();
    connectCamera();
  }

  trigger.addEventListener("click", open);
  return () => {
    trigger.removeEventListener("click", open);
    closeOwned?.();
  };
}
