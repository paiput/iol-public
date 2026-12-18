export interface Estimate {
  readonly priceMinor: number;
  readonly priceBasis: number;
  readonly feesMinor: number;
  readonly totalMinor: number;
}

export interface PurchaseContext {
  readonly sessionKey: string;
  readonly instrumentId: string;
  readonly symbol: string;
  readonly name: string;
  readonly currency: "ARS" | "USD";
  readonly minimum: number;
  readonly step: number;
  readonly maximum: number;
  readonly estimate: (quantity: number) => Estimate;
}

export interface PurchaseDraft extends Estimate {
  readonly instrumentId: string;
  readonly symbol: string;
  readonly currency: PurchaseContext["currency"];
  readonly quantity: number;
}

export type Action = "increase" | "increaseMore" | "decrease" | "accept" | "cancel" | "edit";
export type Stage = "quantity" | "review" | "confirmed" | "cancelled";

export interface PurchaseState {
  readonly stage: Stage;
  readonly draft: PurchaseDraft;
  readonly hasQuoteChanged: boolean;
}
