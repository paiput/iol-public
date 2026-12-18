import { demoContext } from "./demo-instruments";
import { bindPurchase, type PurchaseOptions } from "./modules/purchase/index.js";

export type { Estimate, PurchaseContext, PurchaseDraft, PurchaseOptions } from "./modules/purchase/index.js";

export function mountGesturePurchase(trigger: HTMLElement, options: PurchaseOptions) {
  const moduleBase = import.meta.env.DEV ? location.origin : import.meta.url;
  const base = options.visionBaseUrl ? document.baseURI : moduleBase;
  const path = options.visionBaseUrl ?? "vision/";
  const assets = new URL(path.endsWith("/") ? path : `${path}/`, base);
  return bindPurchase(trigger, options, assets);
}

export function mountGestureDemo(trigger: HTMLElement, options: Omit<PurchaseOptions, "getContext"> = {}) {
  return mountGesturePurchase(trigger, {
    visionBaseUrl: "/iol-gestures/vision/", ...options, getContext: demoContext,
  });
}
