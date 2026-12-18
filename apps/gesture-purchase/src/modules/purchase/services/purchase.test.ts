import { describe, expect, it } from "vitest";
import type { PurchaseContext } from "../types";
import { isSameContext, startPurchase, transition } from "./purchase";

const context: PurchaseContext = {
  sessionKey: "session", instrumentId: "bond", symbol: "AL30", name: "Bonar", currency: "ARS",
  minimum: 100, step: 25, maximum: 260,
  estimate: (quantity) => ({ priceMinor: 5000, priceBasis: 100, feesMinor: 10, totalMinor: 50 * quantity + 10 }),
};

describe("gesture purchase", () => {
  it("starts at the minimum and respects lot sizes at both limits", () => {
    const initial = startPurchase(context);
    expect(initial.draft.quantity).toBe(100);
    expect(transition(initial, "decrease", context).draft.quantity).toBe(100);
    const larger = transition(initial, "increaseMore", context);
    expect(larger.draft.quantity).toBe(225);
    const maximum = transition(larger, "increaseMore", context);
    expect(maximum.draft.quantity).toBe(250);
    expect(transition(maximum, "decrease", context).draft).toMatchObject({ quantity: 225, totalMinor: 11260 });
  });

  it("locks the quantity for review and never confirms a changed estimate", () => {
    const review = transition(startPurchase(context), "accept", context);
    expect(review.stage).toBe("review");
    expect(transition(review, "increase", context)).toBe(review);
    const changed = { ...context, estimate: () => ({ ...review.draft, feesMinor: 20, totalMinor: 5020 }) };
    const refreshed = transition(review, "accept", changed);
    expect(refreshed).toMatchObject({ stage: "review", hasQuoteChanged: true });
    const confirmed = transition(refreshed, "accept", changed);
    expect(confirmed).toMatchObject({ stage: "confirmed", draft: { quantity: 100, totalMinor: 5020 } });
    expect(transition(confirmed, "edit", changed)).toBe(confirmed);
  });

  it("allows editing, but cancellation is terminal", () => {
    const review = transition(startPurchase(context), "accept", context);
    const editing = transition(review, "edit", context);
    expect(transition(editing, "increase", context).draft.quantity).toBe(125);
    const cancelled = transition(review, "cancel", context);
    expect(cancelled.stage).toBe("cancelled");
    expect(transition(cancelled, "accept", context)).toBe(cancelled);
  });

  it("fails closed for invalid lots, session loss and changes of instrument or limits", () => {
    expect(() => startPurchase({ ...context, step: 0 })).toThrow();
    expect(() => startPurchase({ ...context, minimum: 300 })).toThrow();
    expect(isSameContext(context, null)).toBe(false);
    for (const change of [{ sessionKey: "other" }, { instrumentId: "stock" }, { maximum: 200 }]) {
      expect(isSameContext(context, { ...context, ...change })).toBe(false);
    }
  });
});
