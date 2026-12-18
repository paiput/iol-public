import type { Action, PurchaseContext, PurchaseDraft, PurchaseState } from "../types";

export const largeStepCount = 5;

function isPositiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

export function isSameContext(initial: PurchaseContext, current: PurchaseContext | null): boolean {
  return current !== null && initial.sessionKey === current.sessionKey &&
    initial.instrumentId === current.instrumentId && initial.symbol === current.symbol &&
    initial.currency === current.currency && initial.minimum === current.minimum &&
    initial.maximum === current.maximum && initial.step === current.step;
}

function estimateDraft(context: PurchaseContext, quantity: number): PurchaseDraft {
  const { instrumentId, symbol, currency } = context;
  const { priceMinor, priceBasis, feesMinor, totalMinor } = context.estimate(quantity);
  if (!isPositiveInteger(priceMinor) || !isPositiveInteger(priceBasis) ||
      !Number.isSafeInteger(feesMinor) || feesMinor < 0 ||
      !isPositiveInteger(totalMinor) || totalMinor <= feesMinor) {
    throw new Error("Invalid purchase estimate");
  }
  return { instrumentId, symbol, currency, quantity, priceMinor, priceBasis, feesMinor, totalMinor };
}

export function startPurchase(context: PurchaseContext): PurchaseState {
  const { sessionKey, instrumentId, symbol, minimum, maximum, step, currency } = context;
  if (!sessionKey.trim() || !instrumentId.trim() || !symbol.trim() ||
      ![minimum, maximum, step].every(isPositiveInteger) || maximum < minimum ||
      !["ARS", "USD"].includes(currency)) {
    throw new Error("Invalid purchase context");
  }
  return { stage: "quantity", draft: estimateDraft(context, minimum), hasQuoteChanged: false };
}

export function transition(state: PurchaseState, action: Action, context: PurchaseContext): PurchaseState {
  if (state.stage === "confirmed" || state.stage === "cancelled") return state;
  if (action === "cancel") return { ...state, stage: "cancelled" };

  const previous = state.draft;
  if (action === "accept") {
    const draft = estimateDraft(context, previous.quantity);
    const hasQuoteChanged = previous.priceMinor !== draft.priceMinor || previous.priceBasis !== draft.priceBasis ||
      previous.feesMinor !== draft.feesMinor || previous.totalMinor !== draft.totalMinor;
    const stage = state.stage === "review" && !hasQuoteChanged ? "confirmed" : "review";
    return { stage, draft, hasQuoteChanged };
  }
  if (state.stage === "review" && action !== "edit") return state;

  const { minimum, maximum, step } = context;
  const change = { decrease: -1, increase: 1, increaseMore: largeStepCount, edit: 0 }[action];
  const lastIndex = Math.floor((maximum - minimum) / step);
  const index = Math.max(0, Math.min(lastIndex, (previous.quantity - minimum) / step + change));
  return { stage: "quantity", draft: estimateDraft(context, minimum + index * step), hasQuoteChanged: false };
}
